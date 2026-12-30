/**
 * @fileoverview Electron 메인 프로세스
 * @description 앱 초기화, 창 관리, IPC 핸들러 정의
 */

const { app, BrowserWindow, Menu, ipcMain, dialog, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { autoUpdater } = require('electron-updater');
const { isInsideDir } = require('./shared/path-allow');

/**
 * 최소 .env 로더 (dotenv 의존성 없이 동작)
 * - 프로젝트 루트의 ".env" 파일을 읽어 process.env에 주입
 * - 이미 정의된 환경 변수는 덮어쓰지 않음
 * - 파일이 없으면 조용히 무시
 * - 값 후행 공백 trim, 양끝 따옴표 벗김 (이스케이프 미지원)
 *
 * SAMPL-1-49: packaged Electron 환경에서도 동작하도록 다중 경로 시도
 *   - 개발: <repo>/.env (__dirname/../.env)
 *   - packaged: process.resourcesPath/.env (forge.config.js extraResource로 동봉)
 *   - asar 내부 (백업): app.asar/.env
 */
(function loadDotEnv() {
    const candidates = [
        path.join(__dirname, '..', '.env'),
    ];
    if (process.resourcesPath) {
        candidates.push(path.join(process.resourcesPath, '.env'));
    }
    const envPath = candidates.find((p) => {
        try { return fs.existsSync(p); } catch { return false; }
    });
    if (!envPath) return;
    try {
        const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
        for (const line of lines) {
            if (!line || line.trim().startsWith('#')) continue;
            const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*(.*)\s*$/);
            if (!m) continue;
            const [, key, raw] = m;
            let value = raw.trim();
            if ((value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'"))) {
                value = value.slice(1, -1);
            }
            if (!(key in process.env)) process.env[key] = value;
        }
        console.log(`[env] .env 로드 완료: ${envPath}`);
    } catch (e) {
        console.warn('[env] .env 로드 실패:', e.message);
    }
})();

// JUSO 입력 sanitize 상수
// SAMPL-1-47 H-2: defense-in-depth 의도적 중복.
//   shared 카운터파트: src/shared/juso-service.js (sanitizeKeyword)
//   양쪽 sync 필수 — SQL_RESERVED/BAD_CHARS 변경 시 두 파일 동시에 수정할 것
//   main이 신뢰 경계 (renderer 우회 가능성 차단)
const JUSO_SQL_RESERVED = ['OR', 'SELECT', 'INSERT', 'DELETE', 'UPDATE', 'CREATE', 'DROP', 'EXEC', 'UNION', 'FETCH', 'DECLARE', 'TRUNCATE'];
const JUSO_BAD_CHARS = /[<>=%]/;
// SAMPL-1-47 L-2: 정규식 사전 컴파일 (호출당 12회 RegExp 생성 방지)
const JUSO_SQL_PATTERNS = JUSO_SQL_RESERVED.map(w => ({ word: w, re: new RegExp(`\\b${w}\\b`, 'i') }));
function sanitizeJusoKeyword(q) {
    const s = String(q || '').trim();
    if (!s) return { ok: false, error: '검색어를 입력해 주세요.' };
    if (s.length > 80) return { ok: false, error: '검색어가 너무 깁니다 (최대 80자).' };
    if (JUSO_BAD_CHARS.test(s)) return { ok: false, error: '<, >, =, % 문자는 사용할 수 없습니다.' };
    for (const { word, re } of JUSO_SQL_PATTERNS) {
        if (re.test(s)) return { ok: false, error: `"${word}" 같은 예약어는 사용할 수 없습니다.` };
    }
    return { ok: true, value: s };
}
const EXT_API_MAX_CALLS_PER_SEC = 5;

// 자동 업데이트 설정
autoUpdater.logger = console;
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

// GitHub 릴리스에서 업데이트 확인하도록 설정
autoUpdater.setFeedURL({
  provider: 'github',
  owner: 'bluesky78060',
  repo: 'sample-log-electron'
});

// Windows 설치/제거 시 바로가기 생성/삭제 처리
const isSquirrelEvent = require('electron-squirrel-startup');
// 두 번째 실행은 첫 창을 앞으로 가져오고 끝난다 — 두 창이 같은 localStorage 를 서로 덮어 입력이 사라졌다 (SAMPL-1-227).
// 잠금은 userData 폴더 단위다. 설치 이벤트로 뜬 프로세스는 잠그지 않는다(곧 끝나며, 그사이 사용자의 실행을 막지 않게)
const isPrimaryInstance = !isSquirrelEvent && app.requestSingleInstanceLock();
if (!isPrimaryInstance) {
  app.quit();
}

/** @type {Electron.BrowserWindow | null} */
let mainWindow = null;

/** Vite 개발 서버 URL (전체 IPC 핸들러 공통) */

/**
 * M-3: 앱의 실제 docs 디렉토리 절대 경로 (will-navigate 검증용)
 * realpath로 심볼릭 링크 해석 (존재하지 않으면 resolve 경로 사용)
 */
const DOCS_DIR = (() => {
    const resolved = path.resolve(__dirname, '..', 'docs');
    try {
        return fs.realpathSync(resolved);
    } catch {
        return resolved;
    }
})();

/**
 * M-4: IPC 호출 Rate Limiting (DoS 방지)
 * 채널별 호출 횟수를 추적하여 과도한 호출을 차단
 */
const ipcRateLimiter = (() => {
    const callCounts = new Map();
    const WINDOW_MS = 1000;  // 1초 윈도우
    const DEFAULT_MAX_CALLS = 30;    // 초당 최대 30회 (기본값)

    return {
        // SAMPL-1-47 H-1: 채널별로 maxCalls override 가능 (외부 API 등 보수적 제한)
        check(channel, maxCalls = DEFAULT_MAX_CALLS) {
            const now = Date.now();
            const key = channel;
            const entry = callCounts.get(key);

            if (!entry || now - entry.start > WINDOW_MS) {
                callCounts.set(key, { start: now, count: 1 });
                return true;
            }

            entry.count++;
            if (entry.count > maxCalls) {
                console.warn(`[Rate Limit] ${channel}: ${entry.count}회/초 초과 (limit=${maxCalls})`);
                return false;
            }
            return true;
        }
    };
})();

/** 저장 창에서 사용자가 고른 파일 경로 (SAMPL-1-231). 정확히 그 파일만 허용한다. */
const userChosenSavePaths = new Set();

/**
 * 허용된 경로인지 검증 (Path Traversal 방지)
 * realpath를 사용하여 심볼릭 링크 해석 후 실제 경로 확인
 * @param {string} filePath - 검증할 파일 경로
 * @returns {{valid: boolean, resolvedPath?: string, error?: string}} 검증 결과
 */
async function validateFilePath(filePath) {
    if (!filePath || typeof filePath !== 'string') {
        return { valid: false, error: '유효하지 않은 파일 경로입니다.' };
    }

    // 추가 보안 검사
    // 1. Null 바이트 검사
    if (filePath.includes('\0')) {
        return { valid: false, error: '잘못된 파일 경로입니다. (null byte detected)' };
    }

    // 2. 상대 경로 요소 검사 (정규화 전) - 더 엄격한 검사
    const dangerousPatterns = [
        '../', '..\\', // 기본 상대 경로
        '..%2F', '..%5C', // URL 인코딩된 상대 경로
        '%2e%2e%2f', '%2e%2e%5c', // URL 인코딩된 점
        '..%252f', '..%255c', // 이중 인코딩
        '/../', '/..\\', // 절대 경로 내 상대 경로
        '\\..\\'  // Windows UNC 경로
    ];

    for (const pattern of dangerousPatterns) {
        if (filePath.toLowerCase().includes(pattern.toLowerCase())) {
            return { valid: false, error: '상대 경로 패턴이 감지되었습니다.' };
        }
    }

    // 3. URL 인코딩 감지 및 차단
    if (/%[0-9a-fA-F]{2}/.test(filePath)) {
        return { valid: false, error: 'URL 인코딩된 경로는 허용되지 않습니다.' };
    }

    // 4. 파일명 유효성 검사 - 위험한 문자만 차단
    const basename = path.basename(filePath);
    const invalidFilenameChars = /[<>:"|?*\x00-\x1f\\]/;
    if (basename && invalidFilenameChars.test(basename)) {
        return { valid: false, error: '파일명에 허용되지 않은 문자가 포함되어 있습니다.' };
    }

    // 허용된 디렉토리 목록
    const allowedDirs = [
        app.getPath('userData'),      // 앱 데이터 폴더
        app.getPath('documents'),     // 문서 폴더
        app.getPath('downloads'),     // 다운로드 폴더
        app.getPath('desktop'),       // 바탕화면

        // 특정 하위 폴더만 허용
        path.join(app.getPath('documents'), 'SampleLog'),
        path.join(app.getPath('downloads'), 'SampleLog')
    ];

    // 사용자가 설정한 자동저장 폴더도 허용 경로에 추가
    try {
        const settings = loadSettings();
        if (settings.autoSaveFolder) {
            allowedDirs.push(settings.autoSaveFolder);
        }
    } catch (e) {
        // 설정 로드 실패 시 무시
    }

    try {
        // 경로를 절대 경로로 변환
        const absolutePath = path.resolve(filePath);

        // PER-10: 비동기 I/O로 전환 (메인 스레드 블로킹 방지)
        let realPath;
        try {
            await fs.promises.access(absolutePath);
            realPath = await fs.promises.realpath(absolutePath);
        } catch {
            // 파일이 없으면 부모 디렉토리 확인
            const parentDir = path.dirname(absolutePath);
            try {
                await fs.promises.access(parentDir);
                const realParent = await fs.promises.realpath(parentDir);
                realPath = path.join(realParent, path.basename(absolutePath));
            } catch {
                realPath = absolutePath;
            }
        }

        // 정규화된 실제 경로가 허용된 디렉토리 내부인지 확인
        const allowedChecks = await Promise.all(allowedDirs.map(async (allowedDir) => {
            try {
                let realAllowedDir;
                try {
                    await fs.promises.access(allowedDir);
                    realAllowedDir = await fs.promises.realpath(allowedDir);
                } catch {
                    realAllowedDir = allowedDir;
                }
                return isInsideDir(realAllowedDir, realPath);
            } catch {
                return false;
            }
        }));

        // 저장 창에서 사용자가 직접 고른 파일은 허용 폴더 밖(USB 등)이어도 그 파일만 허용한다.
        // 렌더러가 보낸 임의 경로가 아니라 main 의 다이얼로그가 돌려준 경로만 기억한다.
        const chosenByUser = [...userChosenSavePaths].some((p) => path.relative(p, absolutePath) === '');

        if (!allowedChecks.some(Boolean) && !chosenByUser) {
            return { valid: false, error: '허용되지 않은 경로입니다.' };
        }

        return { valid: true, resolvedPath: realPath };
    } catch (error) {
        return { valid: false, error: '경로 검증 중 오류가 발생했습니다.' };
    }
}

/**
 * 한글 메뉴 템플릿 생성
 * @returns {Electron.MenuItemConstructorOptions[]}
 */
const createMenuTemplate = () => {
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    {
      label: '파일',
      submenu: [
        { label: '새로고침', accelerator: 'CmdOrCtrl+R', role: 'reload' },
        { label: '강제 새로고침', accelerator: 'CmdOrCtrl+Shift+R', role: 'forceReload' },
        { type: 'separator' },
        { label: '종료', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }
      ]
    },
    {
      label: '편집',
      submenu: [
        { label: '실행 취소', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
        { label: '다시 실행', accelerator: 'Shift+CmdOrCtrl+Z', role: 'redo' },
        { type: 'separator' },
        { label: '잘라내기', accelerator: 'CmdOrCtrl+X', role: 'cut' },
        { label: '복사', accelerator: 'CmdOrCtrl+C', role: 'copy' },
        { label: '붙여넣기', accelerator: 'CmdOrCtrl+V', role: 'paste' },
        { label: '모두 선택', accelerator: 'CmdOrCtrl+A', role: 'selectAll' }
      ]
    },
    {
      label: '보기',
      submenu: [
        { label: '확대', accelerator: 'CmdOrCtrl+Plus', role: 'zoomIn' },
        { label: '축소', accelerator: 'CmdOrCtrl+-', role: 'zoomOut' },
        { label: '원래 크기', accelerator: 'CmdOrCtrl+0', role: 'resetZoom' },
        { type: 'separator' },
        { label: '전체 화면', accelerator: 'F11', role: 'togglefullscreen' },
        // L-3: 개발 모드에서만 DevTools 메뉴 표시
        ...(process.env.DEV_MODE === '1' || process.argv.includes('--dev') ? [
          { type: 'separator' },
          { label: '개발자 도구', accelerator: 'CmdOrCtrl+Shift+I', role: 'toggleDevTools' }
        ] : [])
      ]
    },
    {
      label: '창',
      submenu: [
        { label: '최소화', accelerator: 'CmdOrCtrl+M', role: 'minimize' },
        { label: '닫기', accelerator: 'CmdOrCtrl+W', role: 'close' }
      ]
    }
  ];

  // macOS 앱 메뉴 추가
  if (process.platform === 'darwin') {
    template.unshift({
      label: '시료 접수 대장',
      submenu: [
        { label: '시료 접수 대장 정보', role: 'about' },
        { type: 'separator' },
        { label: '환경설정...', accelerator: 'Command+,', enabled: false },
        { type: 'separator' },
        { label: '서비스', role: 'services', submenu: [] },
        { type: 'separator' },
        { label: '시료 접수 대장 숨기기', accelerator: 'Command+H', role: 'hide' },
        { label: '기타 숨기기', accelerator: 'Command+Alt+H', role: 'hideOthers' },
        { label: '모두 표시', role: 'unhide' },
        { type: 'separator' },
        { label: '종료', accelerator: 'Command+Q', role: 'quit' }
      ]
    });
  }

  return template;
};

/**
 * 메인 윈도우 생성
 * @returns {void}
 */
const createWindow = () => {
  // 브라우저 창 생성
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1200,
    minHeight: 700,
    title: '시료 접수 대장',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    },
  });

  // 새 창 열기 차단: 외부 http(s) 링크만 시스템 브라우저로, 그 외(javascript: 등)는 거부
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try { const p = new URL(url).protocol; if (p === 'http:' || p === 'https:') shell.openExternal(url); } catch { /* invalid url → deny */ }
    return { action: 'deny' };
  });

  // 앱 로드 전략:
  // 1. VITE_DEV_SERVER_URL 환경변수가 있으면 Vite dev server 사용
  // 2. 없으면 Vite dev server(localhost:3000)에 연결 시도
  // 3. 둘 다 안 되면 빌드된 docs/index.html 로드
  const docsPath = path.join(__dirname, '..', 'docs', 'index.html');

  /** @type {string|null} 현재 로드 원본 (dev server URL 또는 null) */
  let activeDevServerUrl = null;

  async function loadApp() {
    // Vite dev server 연결 시도
    try {
      const http = require('node:http');
      await new Promise((resolve, reject) => {
        const req = http.get(VITE_DEV_SERVER_URL, { timeout: 1000 }, (res) => {
          res.destroy();
          resolve();
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
      });
      activeDevServerUrl = VITE_DEV_SERVER_URL;
      mainWindow.loadURL(VITE_DEV_SERVER_URL);
      console.log(`[App] Vite dev server에서 로드: ${VITE_DEV_SERVER_URL}`);
    } catch {
      // Vite dev server 없음 → 빌드된 파일에서 로드
      if (fs.existsSync(docsPath)) {
        mainWindow.loadFile(docsPath);
        console.log(`[App] 빌드된 파일에서 로드: ${docsPath}`);
      } else {
        // 빌드 파일도 없으면 에러 안내
        mainWindow.loadURL(`data:text/html;charset=utf-8,
          <h2 style="font-family:sans-serif;padding:2rem;">앱을 시작할 수 없습니다</h2>
          <p style="font-family:sans-serif;padding:0 2rem;">
            <code>npm run build</code> 로 빌드하거나<br>
            <code>npm run dev:electron</code> 으로 개발 모드를 시작해주세요.
          </p>`);
      }
    }
  }

  loadApp();

  // 내부 링크 네비게이션 허용 (soil/, water/ 등 하위 폴더)
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (activeDevServerUrl && url.startsWith(activeDevServerUrl)) {
      return; // 개발 모드: 같은 dev server 내 URL 허용
    }
    // M-3: file:// 프로토콜이고 실제 docs 디렉토리 내의 파일이면 허용
    if (url.startsWith('file://')) {
      try {
        const fileUrl = new URL(url);
        const filePath = decodeURIComponent(fileUrl.pathname);
        // Windows: pathname이 /C:/... 형식 → 선행 슬래시 제거
        const normalizedPath = process.platform === 'win32' ? filePath.replace(/^\//, '') : filePath;
        let realFilePath;
        try {
          realFilePath = fs.realpathSync(normalizedPath);
        } catch {
          realFilePath = path.resolve(normalizedPath);
        }
        if (realFilePath.startsWith(DOCS_DIR + path.sep) || realFilePath === DOCS_DIR) {
          return;
        }
      } catch {
        // 경로 파싱 실패 시 차단
      }
    }
    event.preventDefault(); // 외부 URL 차단
  });

  // 개발 모드에서 DevTools 열기
  if (process.env.DEV_MODE === '1' || process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }
};

// Electron 초기화 완료 후 브라우저 창 생성 준비
app.whenReady().then(() => {
  if (!isPrimaryInstance) return; // 끝나는 중인 프로세스는 창을 만들지 않는다
  // CSP (Content-Security-Policy) 및 보안 헤더 설정
  // file:// 프로토콜에만 적용 (외부 URL은 가로채지 않음)
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['file:///*'] },  // 필터: file:// URL만 가로채기 (macOS/Linux)
    (details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self' file:; " +
          // Phase 4 현대화 완료:
          // - script-src: CDN → npm 번들 전환 완료 (Tailwind, SheetJS, DOMPurify, Firebase)
          //   unsafe-inline 제거 완료 (인라인 스크립트 → ES Modules)
          //   SAMPL-1-47: Kakao Postcode CDN 제거 (juso API 자체 모달로 전환)
          // - style-src: Tailwind CDN → 빌드 타임 CSS 전환 완료
          //   unsafe-inline 유지: JS에서 element.style.* 직접 조작 광범위하게 사용
          "script-src 'self' file:; " +
          "style-src 'self' 'unsafe-inline' file: https://fonts.googleapis.com; " +
          "font-src 'self' file: https://fonts.gstatic.com; " +
          "connect-src 'self' https://*.firebaseio.com https://*.googleapis.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.ipify.org https://openapi.foodsafetykorea.go.kr https://business.juso.go.kr; " +
          "img-src 'self' file: data:; " +
          "frame-src 'self'; " +  // SAMPL-1-47: Kakao 우편번호 iframe 도메인 제거
          "object-src 'none'; " +  // Flash, Java 등 플러그인 차단
          "base-uri 'self'; " +     // <base> 태그 제한
          "form-action 'self'; " +   // 폼 제출 대상 제한
          "frame-ancestors 'none'; " + // iframe 내 로드 방지
          "upgrade-insecure-requests;"  // HTTP를 HTTPS로 업그레이드
        ],
        // 추가 보안 헤더
        'X-Content-Type-Options': ['nosniff'],  // MIME 타입 스니핑 방지
        'X-Frame-Options': ['DENY'],  // 클릭재킹 방지
        'X-XSS-Protection': ['1; mode=block'],  // XSS 필터 활성화 (레거시 브라우저용)
        'Referrer-Policy': ['strict-origin-when-cross-origin'],  // Referrer 정보 제한
        'Permissions-Policy': [  // 브라우저 기능 제한
          "camera=(), " +
          "microphone=(), " +
          "geolocation=(), " +
          "payment=()"
        ]
      }
    });
  });

  // 한글 메뉴 적용
  const menu = Menu.buildFromTemplate(createMenuTemplate());
  Menu.setApplicationMenu(menu);

  createWindow();

  // 패키징된 앱에서만 자동 업데이트 체크
  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify();
  }

  // macOS에서 dock 아이콘 클릭 시 창이 없으면 새로 생성
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// 첫 실행이 아직 준비 전이어도 버리지 않는다 — 위 whenReady 가 먼저 등록돼 창을 만든 뒤에 돈다
app.on('second-instance', () => app.whenReady().then(() => {
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}));

// ========================================
// 자동 업데이트 이벤트 핸들러
// ========================================

autoUpdater.on('checking-for-update', () => {
  console.log('업데이트 확인 중...');
});

autoUpdater.on('update-available', (info) => {
  console.log('업데이트 가능:', info.version);
  dialog.showMessageBox({
    type: 'info',
    title: '업데이트 발견',
    message: `새 버전(${info.version})이 있습니다.\n다운로드를 시작합니다.`,
    buttons: ['확인']
  });
});

autoUpdater.on('update-not-available', (info) => {
  console.log('현재 최신 버전입니다:', info.version);
});

autoUpdater.on('download-progress', (progressObj) => {
  console.log(`다운로드 진행: ${Math.round(progressObj.percent)}%`);
});

autoUpdater.on('update-downloaded', (info) => {
  dialog.showMessageBox({
    type: 'info',
    title: '업데이트 준비 완료',
    message: `새 버전(${info.version})이 다운로드되었습니다.\n재시작하여 업데이트를 적용하시겠습니까?`,
    buttons: ['재시작', '나중에']
  }).then(result => {
    if (result.response === 0) {
      autoUpdater.quitAndInstall();
    }
  });
});

autoUpdater.on('error', (err) => {
  // 404 오류 (릴리스 파일 없음)는 무시 - macOS 빌드가 없을 때 발생
  if (err.message && err.message.includes('404')) {
    console.log('업데이트 파일 없음 (정상):', err.message);
    return;
  }
  console.error('업데이트 오류:', err);
});

// 모든 창이 닫히면 앱 종료 (macOS 제외)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// ========================================
// 분석 팝업 윈도우 공통 헬퍼
// ========================================

/** 윈도우 참조 관리 맵 */
const analysisWindows = {};

/**
 * 분석 결과 팝업 윈도우 생성 헬퍼
 * @param {string} key - 윈도우 키 (예: 'heuktoram', 'waterAnalysis')
 * @param {Object} options - { title, width, height, minWidth, minHeight, subPath }
 */
async function openAnalysisPopup(key, options) {
    const existing = analysisWindows[key];
    if (existing && !existing.isDestroyed()) {
        existing.focus();
        return true;
    }

    const win = new BrowserWindow({
        width: options.width || 1400,
        height: options.height || 850,
        minWidth: options.minWidth || 1000,
        minHeight: options.minHeight || 600,
        title: options.title,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        },
    });

    analysisWindows[key] = win;
    win.on('closed', () => { analysisWindows[key] = null; });

    // 새 창 열기 차단 (외부 http(s)만 시스템 브라우저)
    win.webContents.setWindowOpenHandler(({ url }) => {
        try { const p = new URL(url).protocol; if (p === 'http:' || p === 'https:') shell.openExternal(url); } catch { /* invalid url → deny */ }
        return { action: 'deny' };
    });

    // 외부 URL 네비게이션 차단
    win.webContents.on('will-navigate', (event, url) => {
        if (url.startsWith('file://')) {
            try {
                const fileUrl = new URL(url);
                const filePath = decodeURIComponent(fileUrl.pathname);
                const normalizedPath = process.platform === 'win32' ? filePath.replace(/^\//, '') : filePath;
                let realFilePath;
                try { realFilePath = fs.realpathSync(normalizedPath); } catch { realFilePath = path.resolve(normalizedPath); }
                if (realFilePath.startsWith(DOCS_DIR + path.sep) || realFilePath === DOCS_DIR) return;
            } catch { /* 차단 */ }
            event.preventDefault();
            return;
        }
        if (url.startsWith('http://localhost:')) return;
        event.preventDefault();
    });

    // dev server / 빌드 파일 로드
    try {
        const http = require('node:http');
        await new Promise((resolve, reject) => {
            const req = http.get(VITE_DEV_SERVER_URL, { timeout: 1000 }, (res) => { res.destroy(); resolve(); });
            req.on('error', reject);
            req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
        });
        win.loadURL(`${VITE_DEV_SERVER_URL}/${options.subPath}/`);
    } catch {
        const pagePath = path.join(__dirname, '..', 'docs', options.subPath, 'index.html');
        if (fs.existsSync(pagePath)) {
            win.loadFile(pagePath);
        } else {
            win.loadURL(`data:text/html;charset=utf-8,
                <h2 style="font-family:sans-serif;padding:2rem;">${options.title} 페이지를 찾을 수 없습니다</h2>
                <p style="font-family:sans-serif;padding:0 2rem;"><code>npm run build</code>로 빌드해주세요.</p>`);
        }
    }

    return true;
}

// ========================================
// 흙토람 팝업 윈도우
// ========================================

/** @type {Electron.BrowserWindow | null} */
let heuktoramWindow = null;

ipcMain.handle('open-heuktoram', async () => {
    // H-1: 기존 윈도우가 있으면 포커스만 (다중 생성 방지)
    if (heuktoramWindow && !heuktoramWindow.isDestroyed()) {
        heuktoramWindow.focus();
        return true;
    }

    heuktoramWindow = new BrowserWindow({
        width: 1400,
        height: 850,
        minWidth: 1000,
        minHeight: 600,
        title: '흙토람 내보내기',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        },
    });

    // H-1: 창 닫힘 시 참조 정리
    heuktoramWindow.on('closed', () => { heuktoramWindow = null; });

    // 새 창 열기 차단 (외부 http(s)만 시스템 브라우저)
    heuktoramWindow.webContents.setWindowOpenHandler(({ url }) => {
        try { const p = new URL(url).protocol; if (p === 'http:' || p === 'https:') shell.openExternal(url); } catch { /* invalid url → deny */ }
        return { action: 'deny' };
    });

    // M-3: 외부 URL 네비게이션 차단 (메인 윈도우와 동일)
    heuktoramWindow.webContents.on('will-navigate', (event, url) => {
        // M-3: file:// 프로토콜이고 실제 docs 디렉토리 내의 파일이면 허용
        if (url.startsWith('file://')) {
            try {
                const fileUrl = new URL(url);
                const filePath = decodeURIComponent(fileUrl.pathname);
                const normalizedPath = process.platform === 'win32' ? filePath.replace(/^\//, '') : filePath;
                let realFilePath;
                try {
                    realFilePath = fs.realpathSync(normalizedPath);
                } catch {
                    realFilePath = path.resolve(normalizedPath);
                }
                if (realFilePath.startsWith(DOCS_DIR + path.sep) || realFilePath === DOCS_DIR) {
                    return;
                }
            } catch {
                // 경로 파싱 실패 시 차단
            }
            event.preventDefault();
            return;
        }
        if (url.startsWith('http://localhost:')) return;
        event.preventDefault();
    });

    // 메인 윈도우와 동일한 로드 전략

    try {
        const http = require('node:http');
        await new Promise((resolve, reject) => {
            const req = http.get(VITE_DEV_SERVER_URL, { timeout: 1000 }, (res) => {
                res.destroy();
                resolve();
            });
            req.on('error', reject);
            req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
        });
        heuktoramWindow.loadURL(`${VITE_DEV_SERVER_URL}/heuktoram/`);
    } catch {
        // H-3: 파일 없을 때 에러 안내 표시
        const heuktoramPath = path.join(__dirname, '..', 'docs', 'heuktoram', 'index.html');
        if (fs.existsSync(heuktoramPath)) {
            heuktoramWindow.loadFile(heuktoramPath);
        } else {
            heuktoramWindow.loadURL(`data:text/html;charset=utf-8,
                <h2 style="font-family:sans-serif;padding:2rem;">흙토람 페이지를 찾을 수 없습니다</h2>
                <p style="font-family:sans-serif;padding:0 2rem;">
                    <code>npm run build</code>로 빌드해주세요.
                </p>`);
        }
    }

    return true;
});

// ========================================
// 분석 결과 팝업 윈도우 (공통 헬퍼 사용)
// ========================================

ipcMain.handle('open-water-analysis', () =>
    openAnalysisPopup('waterAnalysis', { title: '수질분석 결과 입력', width: 1500, minWidth: 1100, subPath: 'water-analysis' })
);

ipcMain.handle('open-pesticide-analysis', () =>
    openAnalysisPopup('pesticideAnalysis', { title: '잔류농약 분석결과 조회', subPath: 'pesticide-analysis' })
);

ipcMain.handle('open-compost-analysis', () =>
    openAnalysisPopup('compostAnalysis', { title: '퇴·액비 검정결과 조회', width: 1300, height: 800, minWidth: 900, subPath: 'compost-analysis' })
);

ipcMain.handle('open-heavy-metal-analysis', () =>
    openAnalysisPopup('heavyMetalAnalysis', { title: '토양 중금속 분석결과 조회', height: 800, subPath: 'heavy-metal-analysis' })
);

// ========================================
// 파일 시스템 IPC 핸들러
// ========================================

// 파일 저장 다이얼로그
ipcMain.handle('save-file-dialog', async (event, options) => {
    const result = await dialog.showSaveDialog(mainWindow, {
        title: options.title || '파일 저장',
        defaultPath: options.defaultPath || '',
        filters: options.filters || [
            { name: 'JSON Files', extensions: ['json'] },
            { name: 'All Files', extensions: ['*'] }
        ]
    });

    if (!result.canceled && result.filePath) {
        userChosenSavePaths.add(path.resolve(result.filePath));
        return result.filePath;
    }
    return null;
});

// 파일 열기 다이얼로그
ipcMain.handle('open-file-dialog', async (event, options) => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: options.title || '파일 열기',
        filters: options.filters || [
            { name: 'JSON Files', extensions: ['json'] },
            { name: 'All Files', extensions: ['*'] }
        ],
        properties: ['openFile']
    });

    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
    }
    return null;
});

// 파일 쓰기 (경로 검증 포함)
ipcMain.handle('write-file', async (event, filePath, content) => {
    try {
        if (!ipcRateLimiter.check('write-file')) {
            return { success: false, error: '요청이 너무 빈번합니다. 잠시 후 다시 시도하세요.' };
        }
        // 경로 검증
        const validation = await validateFilePath(filePath);
        if (!validation.valid) {
            console.warn(`[보안] 파일 쓰기 거부: ${filePath} - ${validation.error}`);
            return { success: false, error: validation.error };
        }

        await fs.promises.writeFile(validation.resolvedPath, content, 'utf8');
        return { success: true };
    } catch (error) {
        console.error('[write-file] 오류:', error.message);
        return { success: false, error: '파일 저장 중 오류가 발생했습니다.' };
    }
});

// 파일 읽기 (경로 검증 포함)
ipcMain.handle('read-file', async (event, filePath) => {
    try {
        if (!ipcRateLimiter.check('read-file')) {
            return { success: false, error: '요청이 너무 빈번합니다. 잠시 후 다시 시도하세요.' };
        }
        // 경로 검증
        const validation = await validateFilePath(filePath);
        if (!validation.valid) {
            console.warn(`[보안] 파일 읽기 거부: ${filePath} - ${validation.error}`);
            return { success: false, error: validation.error };
        }

        // L-2: 파일 크기 제한 (50MB)
        const MAX_FILE_SIZE = 50 * 1024 * 1024;
        const stat = await fs.promises.stat(validation.resolvedPath);
        if (stat.size > MAX_FILE_SIZE) {
            return { success: false, error: `파일이 너무 큽니다 (최대 ${MAX_FILE_SIZE / 1024 / 1024}MB).` };
        }

        const content = await fs.promises.readFile(validation.resolvedPath, 'utf8');
        return { success: true, content };
    } catch (error) {
        // 없는 파일과 못 읽은 파일을 가른다 — 못 읽은 자동저장 파일은 덮지 않는다 (SAMPL-1-227)
        if (error.code === 'ENOENT') return { success: false, notFound: true, error: '파일이 없습니다.' };
        console.error('[read-file] 오류:', error.message);
        return { success: false, error: '파일 읽기 중 오류가 발생했습니다.' };
    }
});

/**
 * @typedef {Object} Settings
 * @property {string} [autoSaveFolder] - 자동 저장 폴더 경로
 */

/**
 * 자동 저장 설정 파일 경로
 * @returns {string}
 */
function getSettingsPath() {
    return path.join(app.getPath('userData'), 'settings.json');
}

/**
 * 설정 로드
 * @returns {Settings}
 */
function loadSettings() {
    try {
        const settingsPath = getSettingsPath();
        if (fs.existsSync(settingsPath)) {
            // M-6: 파일 크기 제한 (10KB)
            const stat = fs.statSync(settingsPath);
            if (stat.size > 10240) {
                console.warn('[Settings] 설정 파일이 너무 큼:', stat.size);
                return {};
            }
            const data = fs.readFileSync(settingsPath, 'utf-8');
            const settings = JSON.parse(data);

            // M-6: 무결성 검증 — 허용된 키만 유지
            const ALLOWED_KEYS = ['autoSaveFolder', 'theme', 'itemsPerPage', 'firebaseConfig'];
            const validated = {};
            for (const key of ALLOWED_KEYS) {
                if (key in settings) {
                    validated[key] = settings[key];
                }
            }

            // autoSaveFolder 경로 검증
            if (validated.autoSaveFolder && typeof validated.autoSaveFolder === 'string') {
                if (validated.autoSaveFolder.includes('..') || validated.autoSaveFolder.includes('\0')) {
                    console.warn('[Settings] autoSaveFolder 경로 조작 감지:', validated.autoSaveFolder);
                    delete validated.autoSaveFolder;
                }
            }

            return validated;
        }
    } catch (error) {
        console.error('설정 로드 오류:', error);
    }
    return {};
}

/**
 * 설정 저장
 * @param {Settings} settings - 저장할 설정 객체
 * @returns {boolean}
 */
function saveSettings(settings) {
    try {
        const settingsPath = getSettingsPath();
        fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
        return true;
    } catch (error) {
        console.error('설정 저장 오류:', error);
        return false;
    }
}

// 자동 저장 경로 가져오기 (타입별, 연도별로 다른 파일명 사용)
ipcMain.handle('get-auto-save-path', async (event, type, year) => {
    // M-3: type/year 파라미터 검증
    const ALLOWED_TYPES = ['soil', 'water', 'compost', 'heavy-metal', 'heavyMetal', 'pesticide', '잔류농약'];
    if (type && (typeof type !== 'string' || !ALLOWED_TYPES.includes(type))) {
        throw new Error(`허용되지 않는 시료 타입: ${type}`);
    }
    if (year && (typeof year !== 'number' && typeof year !== 'string' || !/^\d{4}$/.test(String(year)))) {
        throw new Error(`유효하지 않은 연도: ${year}`);
    }

    const settings = loadSettings();
    // 연도가 있으면 연도별 파일명 생성 (예: auto-save-heavy-metal-2025.json)
    let fileName;
    if (type && year) {
        fileName = `auto-save-${type}-${year}.json`;
    } else if (type) {
        fileName = `auto-save-${type}.json`;
    } else if (year) {
        fileName = `auto-save-${year}.json`;
    } else {
        fileName = 'auto-save.json';
    }

    if (settings.autoSaveFolder) {
        return path.join(settings.autoSaveFolder, fileName);
    }
    // 기본 경로
    const userDataPath = app.getPath('userData');
    return path.join(userDataPath, fileName);
});

// 자동 저장 폴더 선택
ipcMain.handle('select-auto-save-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: '자동 저장 폴더 선택',
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: '폴더 선택'
    });

    if (result.canceled || result.filePaths.length === 0) {
        return { success: false, canceled: true };
    }

    const selectedFolder = result.filePaths[0];
    const settings = loadSettings();
    settings.autoSaveFolder = selectedFolder;
    saveSettings(settings);

    // 선택한 폴더 경로와 전체 경로 모두 반환
    const defaultFileName = 'auto-save.json';
    return {
        success: true,
        folder: selectedFolder,
        path: path.join(selectedFolder, defaultFileName)
    };
});

// 현재 자동 저장 폴더 가져오기
ipcMain.handle('get-auto-save-folder', async () => {
    const settings = loadSettings();
    return settings.autoSaveFolder || app.getPath('userData');
});

// 앱 데이터 경로 가져오기
ipcMain.handle('get-app-path', async () => {
    return app.getPath('userData');
});

// 앱 버전 가져오기
ipcMain.handle('get-app-version', async () => {
    return app.getVersion();
});

// ========================================
// Firebase 인증 파일 IPC 핸들러
// ========================================

/**
 * Firebase 인증 파일 경로
 * @returns {string}
 */
function getAuthFilePath() {
    return path.join(app.getPath('userData'), 'firebase-auth.json');
}

// 인증 파일 읽기
ipcMain.handle('read-auth-file', async () => {
    try {
        const authFilePath = getAuthFilePath();

        if (!fs.existsSync(authFilePath)) {
            return { exists: false };
        }

        const content = fs.readFileSync(authFilePath, 'utf8');
        return { exists: true, content };
    } catch (error) {
        console.error('[AuthFile] 읽기 오류:', error);
        return { exists: false, error: '인증 파일 읽기 중 오류가 발생했습니다.' };
    }
});

// 인증 파일 저장 (메인 프로세스에서도 검증 - defense-in-depth)
ipcMain.handle('save-auth-file', async (event, content) => {
    try {
        // 크기 제한 (10KB)
        if (!content || typeof content !== 'string' || content.length > 10240) {
            return { success: false, error: '유효하지 않은 내용입니다 (최대 10KB).' };
        }

        // JSON 및 필수 필드 검증
        let config;
        try {
            config = JSON.parse(content);
        } catch {
            return { success: false, error: '유효한 JSON 형식이 아닙니다.' };
        }
        if (!config.apiKey || !config.projectId) {
            return { success: false, error: 'apiKey와 projectId가 필요합니다.' };
        }

        const authFilePath = getAuthFilePath();

        // 경로 검증 추가 (defense-in-depth)
        const validation = await validateFilePath(authFilePath);
        if (!validation.valid) {
            return { success: false, error: validation.error };
        }

        fs.writeFileSync(authFilePath, content, { encoding: 'utf8', mode: 0o600 });
        console.log('[AuthFile] 저장 완료:', authFilePath);
        return { success: true };
    } catch (error) {
        console.error('[AuthFile] 저장 오류:', error);
        return { success: false, error: '인증 파일 저장 중 오류가 발생했습니다.' };
    }
});

// 인증 파일 삭제
ipcMain.handle('delete-auth-file', async () => {
    try {
        const authFilePath = getAuthFilePath();

        if (fs.existsSync(authFilePath)) {
            fs.unlinkSync(authFilePath);
            console.log('[AuthFile] 삭제 완료:', authFilePath);
        }

        return { success: true };
    } catch (error) {
        console.error('[AuthFile] 삭제 오류:', error);
        return { success: false, error: '인증 파일 삭제 중 오류가 발생했습니다.' };
    }
});

// 인증 파일 존재 여부 확인
ipcMain.handle('check-auth-file', async () => {
    try {
        const authFilePath = getAuthFilePath();
        const exists = fs.existsSync(authFilePath);
        return { exists };
    } catch (error) {
        console.error('[AuthFile] 확인 오류:', error);
        return { exists: false, error: '인증 파일 확인 중 오류가 발생했습니다.' };
    }
});

// 인증 파일 선택 다이얼로그 (Electron 네이티브)
ipcMain.handle('select-auth-file', async () => {
    try {
        // 기본 경로: 앱 실행 디렉토리 (프로젝트 루트)
        const defaultPath = process.cwd();
        console.log('[AuthFile] 파일 선택 다이얼로그 열림, 기본 경로:', defaultPath);

        const result = await dialog.showOpenDialog(mainWindow, {
            title: 'Firebase 인증 파일 선택 (firebase-auth.json)',
            defaultPath: defaultPath,
            buttonLabel: '선택',
            filters: [
                { name: 'JSON 파일', extensions: ['json'] },
                { name: '모든 파일', extensions: ['*'] }
            ],
            properties: ['openFile']
        });

        if (result.canceled || result.filePaths.length === 0) {
            return { success: false, canceled: true };
        }

        // 선택한 파일 읽기 (크기 제한: 10KB - 인증 파일은 1KB 미만이어야 정상)
        const selectedPath = result.filePaths[0];
        const stat = fs.statSync(selectedPath);
        if (stat.size > 10240) {
            return { success: false, error: '파일이 너무 큽니다 (최대 10KB). 올바른 인증 파일인지 확인하세요.' };
        }
        // 선택된 파일 경로 검증
        const pathValidation = await validateFilePath(selectedPath);
        if (!pathValidation.valid) {
            return { success: false, error: pathValidation.error };
        }

        const content = fs.readFileSync(selectedPath, 'utf8');

        // JSON 유효성 검사
        try {
            const config = JSON.parse(content);
            if (!config.apiKey || !config.projectId) {
                return { success: false, error: '유효하지 않은 인증 파일입니다. apiKey와 projectId가 필요합니다.' };
            }

            // 인증 파일로 저장
            const authFilePath = getAuthFilePath();
            fs.writeFileSync(authFilePath, content, { encoding: 'utf8', mode: 0o600 });
            console.log('[AuthFile] 선택 및 저장 완료:', authFilePath);

            return { success: true, projectId: config.projectId };
        } catch (parseError) {
            return { success: false, error: '파일이 올바른 JSON 형식이 아닙니다.' };
        }
    } catch (error) {
        console.error('[AuthFile] 선택 오류:', error);
        return { success: false, error: '인증 파일 선택 중 오류가 발생했습니다.' };
    }
});

// 행정안전부 도로명주소 검색 (main process → file:// Origin CORS 우회)
// 보안: confmKey는 main의 process.env.JUSO_API_KEY에서 직접 참조 (렌더러 노출 없음)
ipcMain.handle('juso:search', async (_event, payload) => {
    if (!ipcRateLimiter.check('juso:search', EXT_API_MAX_CALLS_PER_SEC)) {
        return { ok: false, error: '요청이 너무 빈번합니다. 잠시 후 다시 시도하세요.' };
    }
    if (!payload || typeof payload !== 'object') {
        return { ok: false, error: '유효하지 않은 요청입니다.' };
    }
    const { keyword, page = 1, size = 10 } = payload;
    const chk = sanitizeJusoKeyword(keyword);
    if (!chk.ok) return { ok: false, error: chk.error };

    const pageNum = Math.max(1, Math.min(100, Number(page) || 1));
    const sizeNum = Math.max(1, Math.min(50, Number(size) || 10));

    const apiKey = process.env.JUSO_API_KEY || process.env.JUSO_KEY;
    if (!apiKey) {
        return { ok: false, error: 'JUSO_API_KEY가 설정되지 않았습니다. .env 파일을 확인하세요.' };
    }

    const https = require('node:https');
    const params = new URLSearchParams({
        confmKey: apiKey,
        currentPage: String(pageNum),
        countPerPage: String(sizeNum),
        keyword: chk.value,
        resultType: 'json',
        hstryYn: 'N'
    });
    const url = `https://business.juso.go.kr/addrlink/addrLinkApi.do?${params.toString()}`;
    const MAX_RESPONSE_SIZE = 256 * 1024; // 256KB

    return new Promise((resolve) => {
        // Buffer 누적: 청크 경계 UTF-8 다중바이트(한글 3B) 잘림 방어
        const chunks = [];
        let totalSize = 0;
        let aborted = false;
        let timeout = null;
        const finish = (result) => {
            if (aborted) return;
            aborted = true;
            if (timeout) clearTimeout(timeout);
            resolve(result);
        };
        const req = https.get(url, (res) => {
            const status = res.statusCode || 0;
            if (status < 200 || status >= 300) {
                req.destroy();
                return finish({ ok: false, error: `JUSO HTTP ${status} 오류 (점검 중이거나 API 키를 확인하세요).` });
            }
            res.on('data', (chunk) => {
                if (aborted) return;
                chunks.push(chunk);
                totalSize += chunk.length;
                if (totalSize > MAX_RESPONSE_SIZE) {
                    req.destroy();
                    finish({ ok: false, error: 'JUSO 응답이 너무 큽니다.' });
                }
            });
            res.on('end', () => {
                if (aborted) return;
                try {
                    const data = Buffer.concat(chunks).toString('utf8');
                    const json = JSON.parse(data);
                    const results = json?.results;
                    if (!results) return finish({ ok: false, error: 'JUSO 응답 형식 오류' });
                    const common = results.common || {};
                    if (common.errorCode && common.errorCode !== '0') {
                        return finish({ ok: false, error: `JUSO ${common.errorCode}: ${common.errorMessage || ''}`.trim() });
                    }
                    const items = Array.isArray(results.juso) ? results.juso : [];
                    finish({
                        ok: true,
                        total: Number(common.totalCount || items.length || 0),
                        page: Number(common.currentPage || pageNum),
                        size: Number(common.countPerPage || sizeNum),
                        items
                    });
                } catch {
                    finish({ ok: false, error: 'JUSO 응답 파싱 오류' });
                }
            });
        });
        timeout = setTimeout(() => { req.destroy(); finish({ ok: false, error: 'JUSO 호출 시간 초과 (8초).' }); }, 8000);
        req.on('error', (err) => {
            console.error('[juso:search] 네트워크 오류:', err?.message);
            finish({ ok: false, error: 'JUSO 네트워크 오류' });
        });
    });
});

// VWORLD 지번 지오코딩 (main process → Origin 헤더 없음, 도메인 제한 우회)
// 보안: apiKey는 main process의 process.env.VWORLD_API_KEY에서 직접 참조 (렌더러 노출 없음)
ipcMain.handle('vworld-geocode', async (event, { address }) => {
    if (!ipcRateLimiter.check('vworld-geocode', EXT_API_MAX_CALLS_PER_SEC)) {
        return null;
    }
    if (typeof address !== 'string' || address.length === 0 || address.length > 200) {
        return null;
    }
    const apiKey = process.env.VWORLD_API_KEY || process.env.VWORLD_KEY;
    if (!apiKey) {
        console.error('[vworld-geocode] VWORLD_API_KEY가 설정되지 않았습니다.');
        return null;
    }

    const https = require('node:https');
    const url = `https://api.vworld.kr/req/address?service=address&request=getCoord&version=2.0&crs=epsg:4326&address=${encodeURIComponent(address)}&refine=true&simple=false&format=json&type=parcel&key=${apiKey}`;
    const MAX_RESPONSE_SIZE = 100 * 1024; // 100KB
    return new Promise((resolve) => {
        // Buffer 누적: 청크 경계 UTF-8 다중바이트 잘림 방어 (한글 응답 안전)
        const chunks = [];
        let totalSize = 0;
        let aborted = false;
        let timeout = null;
        const finish = (value) => {
            if (aborted) return;
            aborted = true;
            if (timeout) clearTimeout(timeout);
            resolve(value);
        };
        const req = https.get(url, (res) => {
            const status = res.statusCode || 0;
            if (status < 200 || status >= 300) {
                req.destroy();
                return finish(null);
            }
            res.on('data', chunk => {
                if (aborted) return;
                chunks.push(chunk);
                totalSize += chunk.length;
                if (totalSize > MAX_RESPONSE_SIZE) {
                    req.destroy();
                    finish(null);
                }
            });
            res.on('end', () => {
                if (aborted) return;
                try {
                    const data = Buffer.concat(chunks).toString('utf8');
                    const json = JSON.parse(data);
                    const ok = json?.response?.status === 'OK';
                    finish(ok);
                } catch { finish(null); }
            });
        });
        timeout = setTimeout(() => { req.destroy(); finish(null); }, 8000);
        req.on('error', () => { finish(null); });
    });
});

// MRL(식품안전나라) API 키 게터 — 렌더러가 fetch를 직접 수행하므로 키만 전달
// 키 값은 main process의 process.env.FOODSAFETY_API_KEY에서 읽음 (렌더러 노출 최소화)
// 우선순위: 렌더러 localStorage('mrl_api_key') > 이 IPC 반환값 (mrl-api.js에서 결정)
ipcMain.handle('mrl:get-api-key', () => {
    return process.env.FOODSAFETY_API_KEY || '';
});

// PSIS(농촌진흥청 농약등록정보) 농약 용도 조회 — main process 경유(http 엔드포인트라 렌더러 직접 호출 불가)
// 보안: apiKey는 main process의 process.env.RDA_PSIS_API_KEY에서만 참조, 로그에 키 노출 금지
ipcMain.handle('psis:lookup-use', async (event, { korName } = {}) => {
    if (!ipcRateLimiter.check('psis:lookup-use', EXT_API_MAX_CALLS_PER_SEC)) {
        return { useName: null, error: 'rate_limited' };
    }
    if (typeof korName !== 'string' || korName.length === 0 || korName.length > 100) {
        return { useName: null, error: 'invalid_input' };
    }
    const apiKey = process.env.RDA_PSIS_API_KEY;
    if (!apiKey) {
        return { useName: null, error: 'no_key' };
    }

    const http = require('node:http');
    const { parsePsisUseName } = require('./shared/psis-parse');
    // 한글 품목명은 UTF-8 encodeURIComponent로 인코딩 (apiKey는 URL에만, 로그 금지)
    const url = `http://psis.rda.go.kr/openApi/service.do?apiKey=${encodeURIComponent(apiKey)}`
        + `&serviceCode=SVC01&serviceType=AA001&displayCount=20&startPoint=1`
        + `&pestiKorName=${encodeURIComponent(korName)}`;
    const MAX_RESPONSE_SIZE = 512 * 1024; // 512KB
    return new Promise((resolve) => {
        const chunks = [];
        let totalSize = 0;
        let aborted = false;
        let timeout = null;
        const finish = (value) => {
            if (aborted) return;
            aborted = true;
            if (timeout) clearTimeout(timeout);
            resolve(value);
        };
        const req = http.get(url, (res) => {
            const status = res.statusCode || 0;
            if (status < 200 || status >= 300) {
                req.destroy();
                return finish({ useName: null, error: `http_${status}` });
            }
            res.on('data', (chunk) => {
                if (aborted) return;
                chunks.push(chunk);
                totalSize += chunk.length;
                if (totalSize > MAX_RESPONSE_SIZE) {
                    req.destroy();
                    finish({ useName: null, error: 'response_too_large' });
                }
            });
            res.on('end', () => {
                if (aborted) return;
                try {
                    const body = Buffer.concat(chunks).toString('utf8');
                    const parsed = parsePsisUseName(body);
                    // 에러/0건 시 진단용 일부 로그(키는 절대 미포함 — body에는 키 없음)
                    if (parsed.error || !parsed.useName) {
                        const snippet = body.slice(0, 300).replace(/\s+/g, ' ');
                        if (global.logger?.warn) {
                            global.logger.warn(`[psis:lookup-use] "${korName}" 결과없음/오류: ${parsed.error || 'no_useName'} | ${snippet}`);
                        } else {
                            console.warn(`[psis:lookup-use] "${korName}" 결과없음/오류: ${parsed.error || 'no_useName'} | ${snippet}`);
                        }
                    }
                    finish(parsed);
                } catch {
                    finish({ useName: null, error: 'parse_error' });
                }
            });
        });
        timeout = setTimeout(() => { req.destroy(); finish({ useName: null, error: 'timeout' }); }, 8000);
        req.on('error', (err) => {
            console.error('[psis:lookup-use] 네트워크 오류:', err?.message);
            finish({ useName: null, error: 'network_error' });
        });
    });
});
