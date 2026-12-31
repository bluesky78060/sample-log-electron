/**
 * @fileoverview 흙토람 토양검정 일괄입력 서식 내보내기
 * 토양 접수 데이터(soilSampleLogs)를 읽어와 검정 결과를 입력하고
 * 흙토람 서식(.xlsx)으로 내보내는 페이지 스크립트
 */

// ========================================
// 상수 정의
// ========================================

const PYEONG_TO_SQM = 3.3058;

// 시군구 → 시도 추론 테이블
const SIGUNGU_TO_SIDO = {
    // 경상남도
    '창원시':'경상남도','진주시':'경상남도','통영시':'경상남도','사천시':'경상남도','김해시':'경상남도',
    '밀양시':'경상남도','거제시':'경상남도','양산시':'경상남도','의령군':'경상남도','함안군':'경상남도',
    '창녕군':'경상남도','남해군':'경상남도','하동군':'경상남도','산청군':'경상남도',
    '함양군':'경상남도','거창군':'경상남도','합천군':'경상남도',
    // 전북특별자치도
    '전주시':'전북특별자치도','군산시':'전북특별자치도','익산시':'전북특별자치도','정읍시':'전북특별자치도',
    '남원시':'전북특별자치도','김제시':'전북특별자치도','완주군':'전북특별자치도','진안군':'전북특별자치도',
    '무주군':'전북특별자치도','장수군':'전북특별자치도','임실군':'전북특별자치도','순창군':'전북특별자치도',
    '고창군':'전북특별자치도','부안군':'전북특별자치도',
    // 전라남도
    '목포시':'전라남도','여수시':'전라남도','순천시':'전라남도','나주시':'전라남도','광양시':'전라남도',
    '담양군':'전라남도','곡성군':'전라남도','구례군':'전라남도','고흥군':'전라남도','보성군':'전라남도',
    '화순군':'전라남도','장흥군':'전라남도','강진군':'전라남도','해남군':'전라남도','영암군':'전라남도',
    '무안군':'전라남도','함평군':'전라남도','영광군':'전라남도','장성군':'전라남도','완도군':'전라남도',
    '진도군':'전라남도','신안군':'전라남도',
    // 충청북도
    '청주시':'충청북도','충주시':'충청북도','제천시':'충청북도','보은군':'충청북도','옥천군':'충청북도',
    '영동군':'충청북도','증평군':'충청북도','진천군':'충청북도','괴산군':'충청북도','음성군':'충청북도',
    '단양군':'충청북도',
    // 충청남도
    '천안시':'충청남도','공주시':'충청남도','보령시':'충청남도','아산시':'충청남도','서산시':'충청남도',
    '논산시':'충청남도','계룡시':'충청남도','당진시':'충청남도','금산군':'충청남도','부여군':'충청남도',
    '서천군':'충청남도','청양군':'충청남도','홍성군':'충청남도','예산군':'충청남도','태안군':'충청남도',
    // 강원특별자치도
    '춘천시':'강원특별자치도','원주시':'강원특별자치도','강릉시':'강원특별자치도','동해시':'강원특별자치도',
    '태백시':'강원특별자치도','속초시':'강원특별자치도','삼척시':'강원특별자치도','홍천군':'강원특별자치도',
    '횡성군':'강원특별자치도','영월군':'강원특별자치도','평창군':'강원특별자치도','정선군':'강원특별자치도',
    '철원군':'강원특별자치도','화천군':'강원특별자치도','양구군':'강원특별자치도','인제군':'강원특별자치도',
    '양양군':'강원특별자치도',
    // 경기도
    '수원시':'경기도','성남시':'경기도','의정부시':'경기도','안양시':'경기도','부천시':'경기도',
    '광명시':'경기도','평택시':'경기도','동두천시':'경기도','안산시':'경기도','고양시':'경기도',
    '과천시':'경기도','구리시':'경기도','남양주시':'경기도','오산시':'경기도','시흥시':'경기도',
    '군포시':'경기도','의왕시':'경기도','하남시':'경기도','용인시':'경기도','파주시':'경기도',
    '이천시':'경기도','안성시':'경기도','김포시':'경기도','화성시':'경기도','광주시':'경기도',
    '양주시':'경기도','포천시':'경기도','여주시':'경기도','연천군':'경기도','가평군':'경기도','양평군':'경기도',
};

// ========================================
// 공익직불제 이행점검 일괄입력 양식 — 헤더 템플릿 (SAMPL-1-87)
// 데이터는 C열(절대 인덱스 2)부터 시작. 헤더맵 키는 C 기준 상대 인덱스(0=C, 1=D, ...).
// ========================================
const GONGIK_WS_TOTAL_COLS = 40;  // 데이터 열 수 (C~AN)
const GONGIK_WS_C = 2;            // 데이터 시작 절대 인덱스(C열) — A,B는 빈 열(숨김)
const GONGIK_WS_GUIDE = '* 아래 형식과 같이 입력되어야만 일괄입력을 할 수 있습니다.\n'
    + '  - 경영체등록번호는 10자리 숫자로 입력하세요.\n'
    + '  - 신청자 전화번호는 \'-\' 없이 입력하세요(예: 01023456789).\n'
    + '  - 대상지면적의 단위는 ㎡(제곱미터)로 숫자만 입력하세요.\n'
    + '  - 기준년도는 \'직불제 - 이행점검 적합기준 보기\' 메뉴의 \'이행점검명\'을 입력하세요.\n'
    + '  - 원활한 일괄입력을 위하여 1회당 300건 이하의 자료 입력을 권장드립니다.';

// 2행: 대분류 헤더 (C 기준 상대 인덱스)
const GONGIK_WS_HEADER2 = {
    0: '차수', 1: '시료채취일자', 2: '토양검정일', 3: '분석의뢰일(접수일자)', 4: '용도구분',
    6: '채취자명', 7: '시료번호', 8: '경영체등록번호', 9: '경작자명', 10: '대상지',
    17: '상세주소', 18: '경지구분', 20: '경작자 주소', 21: '신청자 전화번호', 22: '대상지면적(㎡)',
    23: '작물명 또는 작물코드', 24: '기준년도', 25: '화학성분값'
};

// 3행: 소분류 헤더 (C 기준 상대 인덱스)
const GONGIK_WS_HEADER3 = {
    4: '구분', 5: '시행전후', 10: '시도', 11: '시군구', 12: '읍면동', 13: '리', 14: '일반·산',
    15: '지번 1', 16: '지번 2', 18: '1차', 19: '2차',
    25: '점토함량', 26: 'pH', 27: '유기물', 28: '유효인산', 29: '교환성칼륨', 30: '교환성칼슘',
    31: '교환성마그네슘', 32: '유효규산', 33: '전기전도도', 34: '석회소요량', 35: '질산태질소',
    36: '양이온치환용량', 37: '암모니아태질소'
};

/**
 * 흙토람 AU(신청인 휴대전화) 값. 010으로 시작하는 11자리만, 아니면 ''(SAMPL-1-198 소유자 결정).
 * 정규화는 farmer-id.js normalizePhone과 같은 규칙이다 — 흙토람 엔트리는 그 모듈을 싣지 않는다.
 */
function heuktoramMobile(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    const raw = String(value).normalize('NFKC').trim();
    let digits = raw.replace(/\D/g, '');
    if (/^\+\s*82/.test(raw)) digits = digits.slice(2);
    else if (digits.startsWith('0082')) digits = digits.slice(4);
    else return /^010\d{8}$/.test(digits) ? digits : '';
    if (!digits.startsWith('0')) digits = `0${digits}`;
    return /^010\d{8}$/.test(digits) ? digits : '';
}

/**
 * 경작자 주소(U~AB) 값 8개. 접수의 addressRoad(도로명) + addressDetail(동/층/호)을 쪼갠다.
 * 도로명·번호를 못 가르면 나머지를 도로명 칸에 그대로 둔다 — 흙토람 쪽 검증에 맡긴다(재 보지 않았다).
 */
function heuktoramFarmerAddress(log) {
    const out = ['', '', '', '', '', '', '', ''];
    const road = String(log.addressRoad || log.address || '').trim();
    const detail = String(log.addressDetail || '').trim();
    const p = window.parseAddressParts ? window.parseAddressParts(road) : null;
    if (!p) { out[3] = road; out[6] = detail; return out; }
    out[0] = p.sido; out[1] = p.sigungu; out[2] = p.eupmyeondong;
    // 도로명은 `테헤란로25길`·`175번길`처럼 숫자가 낀 토큰 전체다. 건물번호는 공백 뒤 숫자이며 그 뒤는 공백·괄호·끝이어야 한다.
    const m = p.rest.match(/^(.+?(?:\d+번?길|[로길]))\s+(\d+)(?:-(\d+))?(?=[\s(,]|$)\s*(.*)$/);
    if (m) {
        out[3] = m[1].trim(); out[4] = m[2]; out[5] = m[3] || '';
        // 괄호 참고항목(법정동·공동주택명)은 AB, 나머지와 상세주소는 AA(동/층/호)
        const tail = m[4];
        out[7] = [...tail.matchAll(/\(([^)]*)\)/g)].map(x => x[1].trim()).filter(Boolean).join(', ');
        const rest = tail.replace(/\([^)]*\)/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '').replace(/\s+/g, ' ');
        out[6] = [rest, detail].filter(Boolean).join(' ');
    } else {
        out[3] = p.rest; out[6] = detail;
    }
    return out;
}

/**
 * 공익직불제 양식 행 생성. 맵 키는 C 기준 상대 인덱스 → C 오프셋 적용해 절대 인덱스에 배치.
 * 0~39 범위를 벗어난 키는 무시하고 경고(외부 양식 열 수 보호).
 */
function makeGongikRow(map) {
    const r = new Array(GONGIK_WS_TOTAL_COLS + GONGIK_WS_C).fill('');
    if (map) {
        for (const k in map) {
            const i = Number(k);
            if (Number.isInteger(i) && i >= 0 && i < GONGIK_WS_TOTAL_COLS) {
                r[GONGIK_WS_C + i] = map[k];
            } else {
                (window.logger?.warn || console.warn)(`[공익직불양식] 컬럼 인덱스 범위 초과 무시: ${k}`);
            }
        }
    }
    return r;
}

// ========================================
// HeuktoramManager 클래스
// ========================================

class HeuktoramManager {
    constructor() {
        this.selectedYear = new Date().getFullYear().toString();
        this.sampleLogs = [];      // 토양 접수 데이터
        this.testResults = {};     // { [rowKey]: { testDate, soiling, clay, pH, ... } }
        this.flatRows = [];        // 테이블에 표시할 flat 행 목록
        this.selectedKeys = new Set();
        this.focusedCell = null;   // { rowIdx, colIdx } 붙여넣기 시작점

        // 검정 결과 필드 정의 (순서 중요)
        this.resultFields = [
            'testDate', 'soiling', 'clay', 'pH', 'organicMatter', 'availableP',
            'exK', 'exCa', 'exMg', 'silica', 'ec', 'limeReq', 'NO3N', 'cec', 'NH4N', 'usageCode'
        ];

        // 검정 결과 유효 범위 (흙토람 기준)
        this.fieldRanges = {
            pH: { min: 3.5, max: 9.5, label: 'pH', unit: '' },
            organicMatter: { min: 1, max: 300, label: '유기물', unit: 'g/kg' },
            availableP: { min: 1, max: 9999, label: '유효인산', unit: 'mg/kg' },
            exK: { min: 0.01, max: 15, label: '교환성 칼륨', unit: 'cmol+/kg' },
            exCa: { min: 0.1, max: 35, label: '교환성 칼슘', unit: 'cmol+/kg' },
            exMg: { min: 0.1, max: 25, label: '교환성 마그네슘', unit: 'cmol+/kg' },
            silica: { min: 5, max: 2000, label: '유효규산', unit: 'mg/kg' },
            ec: { min: 0.01, max: 30, label: '전기전도도', unit: 'dS/m' }
        };

        // 기본 숨김 필드
        this.hiddenFields = new Set(['soiling', 'clay', 'NO3N', 'NH4N']);
        this.showAllColumns = false;

        this.init();
    }

    // ========================================
    // 초기화
    // ========================================

    async init() {
        this.cacheElements();
        this.setDefaultYear();
        this.restoreFromSoilPage();  // 토양 접수 대장에서 전달된 데이터 복원
        this.bindEvents();
        // 분석결과 IDB 초기화 + localStorage 자동 마이그레이션(멱등)
        try { await window.AnalysisDB?.init(); } catch (e) {
            (window.logger?.warn || console.warn)('AnalysisDB 초기화 실패(LS 폴백):', e);
        }
        await this.loadData();
        this.render();
        this.setupResultImporter();

        // 테마 초기화
        if (typeof ThemeManager !== 'undefined') {
            ThemeManager.init();
            this.setupThemeToggle();
        }
    }

    /**
     * 엑셀 결과 가져오기 모달 (Phase 1 — 텍스트 붙여넣기) 연결
     * 설계: docs-internal/HEUKTORAM_RESULT_EXCEL_IMPORT_MODAL_DESIGN.md
     */
    setupResultImporter() {
        if (!window.HeuktoramResultImporter) return;

        const fieldLabels = {
            pH: 'pH', organicMatter: '유기물', availableP: '유효인산',
            exK: '치환성칼륨(K)', exCa: '치환성칼슘(Ca)', exMg: '치환성마그네슘(Mg)',
            silica: '유효규산', ec: 'EC', limeReq: '석회요구량', cec: 'CEC',
        };

        // 흙토람 결과값 소수점 자리수 default (사용자가 모달에서 변경 가능)
        // 0 = 정수 (반올림), 1/2/3 = 해당 소수점 자리수까지
        const fieldDecimals = {
            pH: 1,             // 5.3, 6.7
            organicMatter: 0,  // 29 g/kg (정수)
            availableP: 0,     // 234 mg/kg (정수)
            exK: 2,            // 0.45 cmolc/kg
            exCa: 2,           // 4.20 cmolc/kg
            exMg: 2,           // 1.05 cmolc/kg
            silica: 0,         // 132 mg/kg (정수)
            ec: 2,             // 0.25 dS/m
            limeReq: 0,        // 350 kg/10a (정수)
            cec: 0,            // 13 cmolc/kg (정수)
        };

        // 모달 매핑 UI에서 제외할 필드
        // - testDate: 도구바의 "토양검정일" 일괄적용을 사용
        // - NO3N/NH4N/usageCode/soiling/clay: 흙토람 결과 입력 대상 외
        const IMPORTER_EXCLUDED_FIELDS = new Set(['testDate', 'NO3N', 'NH4N', 'usageCode', 'soiling', 'clay']);
        const importerFields = this.resultFields.filter(f => !IMPORTER_EXCLUDED_FIELDS.has(f));

        this.resultImporter = new window.HeuktoramResultImporter({
            resultFields: importerFields,
            fieldLabels,
            fieldDecimals,
            fieldRanges: this.fieldRanges,
            getFlatRows:    () => this.flatRows,
            getTestResults: () => this.testResults,
            applyResult:    (rowKey, field, value) => {
                if (!this.testResults[rowKey]) this.testResults[rowKey] = {};
                this.testResults[rowKey][field] = value;
            },
            syncToSiblings: (rowKey, field, value) => this.syncToSiblings(rowKey, field, value),
            // 묶음 충돌 판정용 — 화면에 없는 행까지 (SAMPL-1-200)
            getSiblingRows: (row) => this.siblingRowsOf(row),
            bundleOf: (row) => window.SampleBundle.bundleIdOf(row?.log),
            saveTestResults: () => this.saveTestResults(),
            // 다른 창 변경으로 다시 읽었거나 다시 읽기 전이면 미리보기의 행 키를 믿을 수 없다 (SAMPL-1-202)
            dataVersion: () => this._dataVersion || 0,
            isBusy: () => this.blockedByPendingReload(),
            rerender: () => {
                this.render();
                this.validateAllRanges();
            },
        });
        this.resultImporter.init();
    }

    cacheElements() {
        this.yearSelect = document.getElementById('yearSelect');
        this.collectYearInput = document.getElementById('collectYear');
        this.collectorInput = document.getElementById('collector');
        this.bulkTestDateInput = document.getElementById('bulkTestDate');
        this.bulkUsageCodeSelect = document.getElementById('bulkUsageCode');
        this.bulkBeforeAfterSelect = document.getElementById('bulkBeforeAfter');
        this.selectAllCheckbox = document.getElementById('selectAll');
        this.selectAllBtn = document.getElementById('selectAllBtn');
        this.applyBulkBtn = document.getElementById('applyBulkBtn');
        this.exportBtn = document.getElementById('exportBtn');
        this.exportFormatSelect = document.getElementById('exportFormatSelect');
        this.toggleColumnsBtn = document.getElementById('toggleColumnsBtn');
        this.tableBody = document.getElementById('tableBody');
        this.emptyState = document.getElementById('emptyState');
        this.recordCount = document.getElementById('recordCount');
    }

    /**
     * 토양 접수 대장에서 넘어온 경우 sessionStorage에서 연도/선택 ID 복원
     */
    restoreFromSoilPage() {
        // localStorage 임시 키에서 데이터 복원 (팝업 방식 호환)
        const year = localStorage.getItem('heuktoram_year');
        const selectedIdsJson = localStorage.getItem('heuktoram_selected_ids');

        if (year) {
            this.selectedYear = year;
            if (this.yearSelect) this.yearSelect.value = year;
            if (this.collectYearInput) this.collectYearInput.value = year;
            localStorage.removeItem('heuktoram_year');
        }

        if (selectedIdsJson) {
            try {
                const ids = JSON.parse(selectedIdsJson);
                this.preSelectedLogIds = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
            } catch (e) {
                this.preSelectedLogIds = null;
            }
            localStorage.removeItem('heuktoram_selected_ids');
        }

        // 뒤로가기/닫기 버튼 설정
        const backBtn = document.getElementById('backBtn');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                window.close();
            });
        }
    }

    setDefaultYear() {
        const year = new Date().getFullYear().toString();
        this.selectedYear = year;
        if (this.yearSelect) {
            this.yearSelect.value = year;
        }
        if (this.collectYearInput) {
            this.collectYearInput.value = year;
        }
    }

    setupThemeToggle() {
        const btn = document.getElementById('themeToggleBtn');
        if (!btn) return;
        const current = document.documentElement.getAttribute('data-theme');
        if (current === 'dark') btn.classList.add('dark');

        btn.addEventListener('click', () => {
            const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
            ThemeManager.setTheme(isDark ? 'light' : 'dark');
            btn.classList.toggle('dark', !isDark);
        });
    }

    bindEvents() {
        // 연도 변경
        this.yearSelect?.addEventListener('change', async () => {
            this.selectedYear = this.yearSelect.value;
            this._reloadDefers = 0;   // 기다린 횟수는 연도마다 새로 센다
            this.preSelectedLogIds = null;  // 연도 변경 시 필터 초기화 (전체 표시)
            await this.loadData();
            this.render();
        });

        // 다른 창(토양 접수 수정)이 접수나 결과 자리를 바꾸면 다시 읽는다 (SAMPL-1-202).
        // 옛 사본을 들고 있다가 다음 입력에서 연도 전체를 다시 쓰면 옮겨 둔 결과를 옛 자리로 되돌린다.
        window.addEventListener('storage', (e) => {
            // 옮긴 기록도 본다 — 결과가 IndexedDB에만 있으면 결과 쪽 이벤트 없이 기록만 늦게 온다
            const y = this.selectedYear;
            if (![`soilTestResults_${y}`, `soilSampleLogs_${y}`, `soilResultMoves_${y}`].includes(e.key)
                && !e.key?.startsWith(`soilResultMoving_${y}:`)) return;
            this.scheduleExternalReload(100);
        });
        window.addEventListener('pagehide', () => this.flushLsJobs());

        // 전체 선택 체크박스
        this.selectAllCheckbox?.addEventListener('change', () => {
            this.toggleSelectAll(this.selectAllCheckbox.checked);
        });

        // 전체 선택 버튼
        this.selectAllBtn?.addEventListener('click', () => {
            const allSelected = this.selectedKeys.size === this.flatRows.length;
            this.toggleSelectAll(!allSelected);
            if (this.selectAllCheckbox) {
                this.selectAllCheckbox.checked = !allSelected;
            }
        });

        // 토양검정일 선택 시 모든 행에 자동 입력
        this.bulkTestDateInput?.addEventListener('change', () => {
            const testDate = this.bulkTestDateInput.value;
            if (!testDate) return;
            if (this.blockedByPendingReload()) { this.bulkTestDateInput.value = ''; return; }
            for (const row of this.flatRows) this.setResultWithSiblings(row, 'testDate', testDate);
            const saved = this.saveTestResults();
            this.render();
            saved.then(ok => ok && window.showToast?.(`검정일이 전체 ${this.flatRows.length}건에 적용되었습니다.`, 'info'));
        });

        // 검정일 일괄 삭제
        document.getElementById('clearTestDateBtn')?.addEventListener('click', () => {
            if (this.blockedByPendingReload()) return;
            if (!confirm('모든 행의 검정일을 삭제하시겠습니까?')) return;
            for (const row of this.flatRows) this.setResultWithSiblings(row, 'testDate', '');
            if (this.bulkTestDateInput) this.bulkTestDateInput.value = '';
            const n = this.flatRows.length;
            const saved = this.saveTestResults();
            this.render();
            saved.then(ok => ok && window.showToast?.(`검정일이 전체 ${n}건에서 삭제되었습니다.`, 'info'));
        });

        // 일괄 적용
        this.applyBulkBtn?.addEventListener('click', () => this.applyBulkValues());

        // 내보내기 — 선택된 양식으로 분기 (SAMPL-1-87)
        this.exportBtn?.addEventListener('click', () => {
            const fmt = this.exportFormatSelect?.value || 'heuktoram';
            if (fmt === 'gongik') {
                this.exportToGongik();
            } else {
                this.exportToHeuktoram();
            }
        });

        // 전체 보기 토글
        this.toggleColumnsBtn?.addEventListener('click', () => this.toggleHiddenColumns());
        // 초기 숨김 적용
        this.applyColumnVisibility();

        // 붙여넣기 핸들러 (테이블 영역)
        document.addEventListener('paste', (e) => this.handlePaste(e));

        // 키보드 네비게이션
        document.addEventListener('keydown', (e) => this.handleKeydown(e));
    }

    // ========================================
    // 데이터 로드/저장
    // ========================================

    async loadData() {
        // 토양 접수 데이터 로드
        const shifted = [];
        this.sampleLogs = this.loadSampleLogs(this.selectedYear, shifted);
        this._dataVersion = (this._dataVersion || 0) + 1;   // 가져오기 미리보기가 옛 행으로 계산됐는지 (setupResultImporter)
        // 이 레코드와 함께 읽은 옮긴 기록 — 칸마다 「그렸을 때」 기준으로 남긴다 (restoreEditingCell)
        this._loadedMoveIds = new Set(window.SoilResultRekey.readMoves(this.selectedYear).map(e => e.id));

        // 검정 결과 로드 (IDB 우선, 실패 시 localStorage 폴백)
        this.testResults = await this.loadTestResults();
        if (shifted.length > 0) {   // 옛 꼬리표 이관으로 다른 작물 행에 보일 수 있는 결과 (SAMPL-1-207 B)
            if (!this._legacyWarned) this._legacyWarned = new Set();
            const msg = window.SoilResultRekey.legacyShiftMessage(shifted, [this.testResults], this._legacyWarned, this.selectedYear);
            if (msg) window.showToast?.(msg, 'warning', 12000);
        }
        // 저장 때 이 창이 바꾼 칸만 가려 쓰는 기준 (saveTestResults)
        try { this._savedResults = JSON.parse(JSON.stringify(this.testResults)); } catch { this._savedResults = null; }
        // 아직 쓰지 못한 이 창의 변경은 다른 창이 옮긴 자리로 따라 옮긴 뒤, 다시 읽은 값 위에 얹어 보여 준다
        const RP = window.SoilResultRekey;
        if (!this._seenMoves) this._seenMoves = {};
        const seen = this._seenMoves[this.selectedYear];
        const failed = this._failedOps?.[this.selectedYear];
        const moveLog = RP.readMoves(this.selectedYear);
        if (failed) {
            // 행 신원(meta)이 있는 변경은 그 작물을 따라간다 — 키만 옮기면 기록이 없을 때 그 자리에 옮겨 온 다른 작물에 쓴다.
            // 메타는 저장소마다 따로다 — 두 저장소는 다른 때에 실패해 같은 키가 서로 다른 작물을 가리킬 수 있다
            const dropped = new Set();
            for (const side of ['ls', 'idb']) {
                const metaIn = failed.meta[side];
                let rest = new Map([...failed[side]].filter(([k]) => !metaIn.has(k)));
                if (seen) for (const entry of moveLog) if (!seen.has(entry.id)) rest = RP.remapOps(rest, entry);
                const t = this.traceOps(new Map([...failed[side]].filter(([k]) => metaIn.has(k))), metaIn, this.selectedYear, { logs: this.sampleLogs });
                failed[side] = RP.mergeOps(rest, t.ops);
                failed.meta[side] = t.meta;
                t.dropped.forEach(k => dropped.add(k));
            }
            this.toastDroppedOps(dropped.size);
        }
        this._seenMoves[this.selectedYear] = new Set(moveLog.map(e => e.id));
        // 읽어 온 저장소의 실패분만, 바꾸기 전 값이 그대로인 칸에만 얹는다. 기준 사본도 같이 맞춰
        // 다음 저장이 이것을 새 변경으로 보고 대조 없이 쓰지 않게 한다 — 다시 쓰기는 실패 대기열이 대조하며 한다
        const pending = failed && (this._resultsSource === 'idb' ? failed.idb : failed.ls);
        if (pending && pending.size > 0) {
            const before = JSON.stringify(this.testResults);
            RP.applyOps(this.testResults, pending, { cas: true });
            if (this._savedResults && JSON.stringify(this.testResults) !== before) {
                try { this._savedResults = JSON.parse(JSON.stringify(this.testResults)); } catch { /* 기준 사본은 그대로 */ }
            }
        }

        // flat rows 생성
        this.buildFlatRows();

        // 묶음에 나중에 넣은 지번의 빈 칸을 채우고, 값이 갈린 칸은 알린다 (SAMPL-1-200)
        const rec = this.reconcileBundleResults();
        if (rec.filled > 0) this.saveTestResults();
        if (rec.conflicts.length > 0) {
            const head = rec.conflicts.slice(0, 3)
                .map(c => `묶음 ${c.label} ${c.field === 'landClass1' ? '경지구분' : (this.fieldRanges?.[c.field]?.label || c.field)}`).join(', ');
            const tail = rec.conflicts.length > 3 ? ` 외 ${rec.conflicts.length - 3}건` : '';
            window.showToast?.(`⚠️ 한 시료 묶음 안에 값이 서로 다른 칸이 있습니다: ${head}${tail}. 확인 후 한 번 다시 입력하세요.`, 'warning');
        }
    }

    /** 보던 접수만 다시 보여 준다 — 토양 목록에서 골라 연 화면이 전체로 바뀌지 않게 */
    async reloadFromOtherWindow() {
        this._reloadScheduled = false;
        // 입력 중이거나 붙잡아 둔 칸의 작물이 바뀌었는데 옮긴 기록이 아직 안 왔으면(접수를 먼저 쓰고 결과를 옮긴다) 조금 기다린다
        const editing = [...(this._heldEdits || [])];
        const focused = this.captureEditingCell();
        if (focused) editing.push(focused);
        // 토양 창이 결과를 옮기는 중이면 기다린다 — 옮기기 전 배치로 입력하면 뒤이어 오는 이동이 그 칸을 덮는다
        if (window.SoilResultRekey.movingPending(this.selectedYear)) {
            this.scheduleExternalReload(150);
            return;
        }
        if (editing.length > 0 && (this._reloadDefers || 0) < 20) {
            const logs = this.loadSampleLogs();
            const moves = window.SoilResultRekey.readMoves(this.selectedYear);
            if (editing.some(ed => this.traceEdit(ed, moves, logs) === undefined)) {
                this._reloadDefers = (this._reloadDefers || 0) + 1;
                this.scheduleExternalReload(150);
                return;
            }
        }
        this._reloadDefers = 0;
        try {
            const all = this.allRows || [];
            if (all.length > 0 && this.flatRows.length < all.length) {
                this.preSelectedLogIds = new Set(this.flatRows.map(r => r.log.id));
            }
            await this.loadData();
            this.render();
            const held = this._heldEdits || [];
            this._heldEdits = [];
            const moves = window.SoilResultRekey.readMoves(this.selectedYear);
            for (const ed of held) {
                if (ed.text.trim() === ed.orig.trim()) continue;
                const t = this.traceEdit(ed, moves, this.sampleLogs);
                if (!t) { this.toastDroppedEdit(ed); continue; }
                const i = this.flatRows.findIndex(r => r.key === t.key);
                const td = i >= 0 ? this.tableBody?.querySelector(`td[data-row="${i}"][data-field="${ed.field}"]`) : null;
                if (td) td.textContent = ed.text.trim();
                this.handleCellEdit(t.key, ed.field, ed.text.trim());
            }
        } finally {
            this._reloadPending = this._reloadScheduled;   // 다시 읽기가 실패해도 붙잡기·막기를 풀어 둔다
        }
    }

    /** 다른 창의 변경을 다시 읽기 전에는 여러 칸을 한꺼번에 쓰지 않는다 — 들고 있는 키가 이미 다른 작물 자리일 수 있다 */
    blockedByPendingReload() {
        if (!this._reloadPending) return false;
        window.showToast?.('다른 창에서 접수가 바뀌어 다시 읽는 중입니다. 잠시 뒤 다시 해 주세요.', 'warning');
        return true;
    }

    /** 다른 창의 변경을 다시 읽기로 한다. 다시 읽기 전까지 칸을 떠나도 바로 저장하지 않는다 (blur 참조) */
    scheduleExternalReload(ms) {
        clearTimeout(this._externalReloadTimer);
        this._reloadPending = true;
        this._reloadScheduled = true;
        this._externalReloadTimer = setTimeout(() => this.reloadFromOtherWindow(), ms);
    }

    /** @returns {{key: string, logId: string}|null|undefined} SoilResultRekey.traceKey 참조 */
    traceEdit(ed, moves, logs) {
        if (ed.year !== this.selectedYear) return null;
        return window.SoilResultRekey.traceKey({ key: ed.key, logId: ed.logId, fp: ed.fp, seen: ed.seen }, moves, logs);
    }

    toastDroppedEdit(ed) {
        const label = this.fieldRanges?.[ed.field]?.label || ed.field;
        window.showToast?.(`⚠️ 입력 중이던 ${ed.display} ${ed.cropName} ${label} 값 「${ed.text.trim()}」은 다른 창에서 그 행이 지워지거나 바뀌어 반영하지 않았습니다. 확인 후 다시 입력하세요.`, 'warning', 8000);
    }

    /**
     * 칸 변경마다 그 행이 어느 레코드의 어떤 모양이었는지 (traceOps 가 쓰기 전에 따라간다)
     * @param {Map<string, any>} ops
     */
    opMeta(ops) {
        const byKey = new Map((this.allRows || []).map(r => [r.key, r]));
        const meta = new Map();
        for (const k of ops.keys()) {
            const row = byKey.get(k);
            if (row?.log) meta.set(k, { logId: String(row.log.id), fp: this.logFingerprint(row.log), seen: this._loadedMoveIds || new Set() });
        }
        return meta;
    }

    /**
     * 칸 변경을 지금 그 작물의 행 키로 옮긴다. 키와 바꾸기 전 값만으로는 그 자리에 값이 같은 다른 작물이 옮겨 왔는지 모른다.
     * 옮긴 기록 없이 행 모양이 바뀌었으면 어느 작물인지 확정할 수 없어 버린다(dropped).
     * keepPending 이면 아직 기록이 오지 않은 변경은 옛 키에 둔다 — 결과를 옮기는 중이면 뒤따르는 이동이 함께 옮긴다.
     * @param {Map<string, any>} ops @param {Map<string, any>} meta @param {string} year
     * @param {{keepPending?: boolean, logs?: Array<any>}} [opts]
     */
    traceOps(ops, meta, year, opts = {}) {
        const RP = window.SoilResultRekey;
        const moves = RP.readMoves(year);
        const logs = opts.logs || this.currentLogs(year);
        const ids = new Set(moves.map(e => e.id));
        let out = new Map();
        const outMeta = new Map();
        const dropped = [];
        for (const [k, op] of ops) {
            const m = meta?.get(k);
            const t = m ? RP.traceKey({ key: k, logId: m.logId, fp: m.fp, seen: m.seen }, moves, logs) : { key: k };
            if (t === undefined && opts.keepPending) {
                out = RP.mergeOps(out, new Map([[k, op]]));
                outMeta.set(k, m);
                continue;
            }
            if (!t) { dropped.push(k); continue; }
            out = RP.mergeOps(out, new Map([[t.key, op]]));
            if (m) outMeta.set(t.key, { logId: t.logId, fp: RP.fingerprint(logs.find(l => String(l.id) === t.logId)), seen: ids });
        }
        return { ops: out, meta: outMeta, dropped };
    }

    /** 읽기 전용 지금 레코드 — 저장마다 따라가므로 저장본이 그대로면 다시 해석하지 않는다 */
    currentLogs(year) {
        let raw = null;
        try { raw = localStorage.getItem(`soilSampleLogs_${year}`); } catch { /* 아래에서 다시 읽는다 */ }
        const c = this._logsCache;
        if (c && c.year === year && c.raw === raw && raw != null) return c.logs;
        const logs = this.loadSampleLogs(year);
        this._logsCache = { year, raw, logs };
        return logs;
    }

    toastDroppedOps(n) {
        if (!n) return;
        (window.logger?.warn || console.warn)(`[heuktoram] 저장하지 못한 변경 ${n}칸은 그 행이 다른 창에서 바뀌어 버렸습니다`);
        window.showToast?.(`⚠️ 저장하지 못했던 결과 ${n}칸은 다른 창(토양 접수 수정)에서 그 행의 작물이 바뀌어 반영하지 않았습니다. 값을 확인하고 다시 입력하세요.`, 'warning', 8000);
    }

    /** @param {string} [year] @param {Array<{before: any, after: any}>} [shiftedOut] 옛 꼬리표를 이관한 레코드(이관 전 사본과 함께) */
    loadSampleLogs(year = this.selectedYear, shiftedOut = null) {
        const key = `soilSampleLogs_${year}`;
        try {
            const data = localStorage.getItem(key);
            if (!data) return [];
            const parsed = JSON.parse(data);
            if (!Array.isArray(parsed)) return [];
            // 옛 꼬리표 배정(`crops[].subLotTarget`)을 실제 이동으로 이관한다 (SAMPL-1-161).
            //
            // ⚠️ 흙토람은 localStorage를 **직접** 읽으므로 토양 화면의 로드 훅이 닿지 않는다.
            //    이걸 빼면 담당자가 토양 화면에서 저장 동작을 하기 전까지
            //    시비처방 서식이 배정을 반영하지 못한다 — 이 티켓이 고치려던 결함 그대로다.
            //    여기서는 **읽은 사본만** 고치고 localStorage에 쓰지 않는다(멱등).
            //    ⚠️ 옵셔널 체이닝이지만 **조용히 넘어가지는 않는다.** 모듈이 없으면
            //       이관이 통째로 안 도는데 화면은 멀쩡해 보여 아무도 모른다.
            if (typeof window.SubLotIdentity?.migrateParcels !== 'function') {
                (window.logger?.error || console.error)(
                    '[heuktoram] SubLotIdentity가 없어 하위필지 배정 이관을 건너뜁니다 — ' +
                    '옛 배정이 시비처방 서식에 반영되지 않습니다 (SAMPL-1-161).');
            } else {
                parsed.forEach(log => {
                    if (log && Array.isArray(log.parcels)) {
                        const before = shiftedOut && window.SoilResultRekey.hasLegacyTargets(log) ? JSON.parse(JSON.stringify(log)) : null;
                        if (window.SubLotIdentity.migrateParcels(log.parcels) > 0 && before) shiftedOut.push({ before, after: log });
                    }
                });
            }
            // 접수번호 오름차순 정렬 (숫자 우선, F접두사 포함, -N 접미사 포함)
            return parsed.sort((a, b) => {
                const toNum = s => {
                    if (!s) return Infinity;
                    const str = String(s).replace(/^F/i, '');
                    const match = str.match(/^(\d+(?:\.\d+)?)-(\d+)$/);
                    if (match) return parseFloat(match[1]) + parseInt(match[2]) * 0.001;
                    const n = parseFloat(str);
                    return isNaN(n) ? Infinity : n;
                };
                return toNum(a.receptionNumber) - toNum(b.receptionNumber);
            });
        } catch (e) {
            (window.logger?.error || console.error)('토양 접수 데이터 로드 실패:', e);
            return [];
        }
    }

    async loadTestResults() {
        // IDB 우선 (init에서 마이그레이션 완료 보장)
        this._resultsSource = 'ls';
        const lsKey = `soilTestResults_${this.selectedYear}`;
        if (window.AnalysisDB?.isReady?.()) {
            try {
                // fire-and-forget IDB write의 갭 차단: 진행 중 저장 완료까지 대기
                if (this._pendingIdbSave) { await this._pendingIdbSave.catch(() => {}); }
                const map = await window.AnalysisDB.getMap('soil', this.selectedYear);
                this._resultsSource = 'idb';
                return map || {};
            } catch (e) {
                (window.logger?.warn || console.warn)('IDB 검정 결과 로드 실패, LS 폴백:', e);
            }
        }
        // 폴백: localStorage (IDB 미초기화 또는 오류 시)
        if (this._pendingLsSave) await this._pendingLsSave;
        try {
            const data = localStorage.getItem(lsKey);
            if (!data) return {};
            return JSON.parse(data) || {};
        } catch (e) {
            (window.logger?.error || console.error)('검정 결과 로드 실패:', e);
            return {};
        }
    }

    /**
     * 검정 결과 저장: 동기 호출 호환을 위해 inner는 fire-and-forget.
     * 1) IDB(영속 주 저장소)에 비동기 저장
     * 2) localStorage(LS)에 백업 미러(rollback 안전 + 동기 폴백 지원)
     * @returns {Promise<boolean>} 주 저장소(IDB, 없으면 LS)에 썼는지 — false 면 이미 알렸다. 호출자는 성공 안내를 하지 않는다 (SAMPL-1-221)
     */
    saveTestResults() {
        const lsKey = `soilTestResults_${this.selectedYear}`;
        const year = this.selectedYear;
        const RP = window.SoilResultRekey;
        // 진짜 스냅샷(깊은 복사): 이후 this.testResults 변경이 IDB 비동기 write에 영향 주지 않도록
        let snapshot;
        try { snapshot = JSON.parse(JSON.stringify(this.testResults || {})); }
        catch { snapshot = { ...(this.testResults || {}) }; } // 순환참조 등 극단 케이스 폴백
        // 이 창이 바꾼 칸만 쓴다 (SAMPL-1-202) — 연도 전체·행 통째로 쓰면 다른 창(토양 접수 수정)이
        // 옮겨 둔 결과를 이 창의 옛 사본으로 되돌린다. 쓰지 못한 변경은 남겨 다음 저장 때 다시 쓰되,
        // 그 칸이 아직 바꾸기 전 값일 때만 쓴다(그 사이 다른 작물의 결과가 옮겨 왔으면 덮지 않는다).
        const ops = RP.diffOps(this._savedResults, snapshot);
        const opsMeta = this.opMeta(ops);
        this._savedResults = snapshot;
        if (!this._failedOps) this._failedOps = {};
        const failed = this._failedOps[year] || (this._failedOps[year] = { ls: new Map(), idb: new Map(), meta: { ls: new Map(), idb: new Map() } });
        /** 그 저장소의 실패분과 메타를 함께 꺼낸다 */
        const takeFailed = (side) => {
            const ops = failed[side], meta = failed.meta[side];
            failed[side] = new Map();
            failed.meta[side] = new Map();
            return { retry: ops, retryMeta: meta };
        };
        const reportConflicts = (conflicts) => {
            if (conflicts.length === 0) return;
            (window.logger?.warn || console.warn)('[heuktoram] 저장하지 못했던 변경이 다른 창의 수정과 겹쳐 버렸습니다:', conflicts);
            window.showToast?.(`⚠️ 저장하지 못했던 결과 ${conflicts.length}칸이 다른 창(토양 접수 수정)에서 옮겨진 값과 겹쳐 반영하지 않았습니다. 값을 확인하세요.`, 'warning');
        };
        // LS 백업(용량 초과 시 IDB는 계속) — 못 쓴 변경은 다음 저장에 다시.
        // 다른 창과 겹쳐 쓰지 않게 락 안에서 쓴다(withResultsLock). 락을 기다리는 동안 창이 닫히면 flushLsJobs가 바로 쓴다
        // 기다리는 동안 다른 창이 결과를 옮겼을 수 있다 — 쓰기 직전에 변경마다 그 작물의 지금 자리를 찾는다 (traceOps)
        const trace = (retry, retryMeta, opts) => {
            const r = this.traceOps(retry, retryMeta, year, opts);
            const n = this.traceOps(ops, opsMeta, year, opts);
            return { retry: r.ops, ops: n.ops, meta: new Map([...r.meta, ...n.meta]), dropped: new Set([...r.dropped, ...n.dropped]).size };
        };
        const keepFailed = (side, t) => {
            failed[side] = RP.mergeOps(RP.mergeOps(t.retry, t.ops), failed[side]);
            for (const [k, m] of t.meta) failed.meta[side].set(k, m);
        };
        const idbPrimary = !!window.AnalysisDB?.isReady?.();
        let lsOk = true;
        (this._lsJobs || (this._lsJobs = [])).push(() => {
            const { retry: lsRetry, retryMeta: lsRetryMeta } = takeFailed('ls');
            if (lsRetry.size === 0 && ops.size === 0) return;
            const idbReady = !!window.AnalysisDB?.isReady?.();
            // 결과를 옮기는 중이면 옛 키에 쓴다 — 토양 창이 같은 락 안에서 백업을 옮길 때 함께 옮긴다
            const t = trace(lsRetry, lsRetryMeta, { keepPending: RP.movingPending(year) });
            if (!idbReady) this.toastDroppedOps(t.dropped);   // IDB가 있으면 그쪽 저장이 알린다
            const conflicts = [];
            try {
                let map;
                try { map = JSON.parse(localStorage.getItem(lsKey) || '{}') || {}; }
                catch { map = JSON.parse(JSON.stringify(snapshot)); } // 깨진 백업은 이 창 사본으로 갈아 끼운다
                RP.applyOps(map, t.retry, { cas: true, conflicts });
                localStorage.setItem(lsKey, JSON.stringify(RP.applyOps(map, t.ops)));
            } catch (e) {
                lsOk = false;
                keepFailed('ls', t);
                (window.logger?.warn || console.warn)('LS 백업 실패(다음 저장 때 다시):', e);
            }
            if (!idbReady) reportConflicts(conflicts); // IDB가 없으면 LS가 기준이다
        });
        this._pendingLsSave = RP.withResultsLock(() => this.flushLsJobs())
            .catch(e => { lsOk = false; (window.logger?.warn || console.warn)('LS 백업 실패:', e); });
        // IDB 영속 저장 — 진행 중 promise를 보관해 loadTestResults에서 await(fire-and-forget 갭 차단).
        // 앞 저장이 끝난 뒤, 그때까지 실패한 변경을 합쳐 쓴다(키 단위 쓰기는 순서가 바뀌면 옛 값이 이긴다)
        if (idbPrimary) {
            const DB = window.AnalysisDB;
            this._pendingIdbSave = (this._pendingIdbSave || Promise.resolve()).then(async () => {
                const { retry, retryMeta } = takeFailed('idb');
                if (retry.size === 0 && ops.size === 0) return true;
                const RETRY = {};
                const keysOf = (t) => [...new Set([...t.retry.keys(), ...t.ops.keys()])];
                let t = null;
                // 자리 찾기는 트랜잭션 안에서 다시 한다 — 토양 창의 이동은 같은 저장소의 트랜잭션이라 그 사이에 끼지 않는다.
                // 트랜잭션을 기다리는 동안 이동이 끝나 자리가 바뀌었거나 옮기는 중이면 처음부터 다시 한다
                for (let attempt = 0; ; attempt++) {
                    // 토양 창이 결과를 옮기는 중이면 끝날 때까지 — 옮긴 기록이 남아야 변경을 새 자리로 따라 옮긴다
                    await this.waitWhileMoving(year);
                    const keys = keysOf(trace(retry, retryMeta));
                    if (keys.length === 0) { t = trace(retry, retryMeta); break; }
                    const conflicts = [];
                    try {
                        await DB.updateKeys('soil', year, keys, (partial) => {
                            if (attempt < 5 && RP.movingPending(year)) throw RETRY;
                            t = trace(retry, retryMeta);
                            if (attempt < 5 && keysOf(t).some(k => !keys.includes(k))) throw RETRY;
                            RP.applyOps(partial, t.retry, { cas: true, conflicts });
                            return RP.applyOps(partial, t.ops);
                        });
                        reportConflicts(conflicts);
                        break;
                    } catch (e) {
                        if (e === RETRY) continue;
                        t = t || trace(retry, retryMeta);
                        keepFailed('idb', t);
                        (window.logger?.error || console.error)('IDB 검정 결과 저장 실패(다음 저장 때 다시):', e);
                        return false;
                    }
                }
                this.toastDroppedOps(t.dropped);
                return true;
            });
        }
        // 못 쓴 변경은 위에서 남겨 다음 저장이 다시 쓴다 — 화면 값은 그대로 두고 알리기만 한다
        const primary = idbPrimary
            ? this._pendingIdbSave.then(ok => ok !== false, () => false)
            : this._pendingLsSave.then(() => lsOk);
        return primary.then(ok => {
            if (!ok) window.ResultStore.notifyFailure(null);
            return ok;
        });
    }

    /** 토양 창이 결과를 옮기는 중이면 끝날 때까지 기다린다 (표시는 MOVING_TTL 뒤 저절로 무시된다) */
    async waitWhileMoving(year) {
        for (let i = 0; i < 120 && window.SoilResultRekey.movingPending(year); i++) {
            await new Promise(r => setTimeout(r, 100));
        }
    }

    /** 쌓인 LS 백업 쓰기를 순서대로 실행한다 */
    flushLsJobs() {
        const jobs = (this._lsJobs || []).splice(0);
        for (const job of jobs) job();
    }

    /**
     * 접수 데이터를 필지 단위로 flat 행 목록으로 변환
     */
    buildFlatRows() {
        // 결과 복사(syncToSiblings)는 화면에 없는 행에도 닿아야 한다 — 토양 목록에서 묶음의 일부만
        // 골라 열어도 나머지 번호에 같은 결과가 들어가야 한다 (SAMPL-1-200). 그래서 전체 행을 따로 둔다.
        // 행 key는 레코드 id·필지·작물 위치로 정해지므로 화면 행과 전체 행의 key가 같다.
        const preselected = this.preSelectedLogIds && this.preSelectedLogIds.size > 0 ? this.preSelectedLogIds : null;
        this.allRows = [];
        for (const log of this.sampleLogs) this.allRows.push(...this._rowsForLog(log));
        this._bundleIndex = window.SampleBundle.indexBundles(this.sampleLogs);
        this.flatRows = preselected ? this.allRows.filter(r => preselected.has(r.log.id)) : [...this.allRows];
        this.preSelectedLogIds = null;
    }

    /** 레코드 1건 → 흙토람 행들 (필지·작물·하위필지 펼침) */
    _rowsForLog(log) {
        const rows = [];
        if (!log.parcels || log.parcels.length === 0) {
            // 접수번호에 '-숫자' 패턴이 있으면 하위필지로 인식 (예: 468-1)
            const rNum = String(log.receptionNumber || '');
            const subLotMatch = rNum.match(/^(.+)-(\d+)$/);
            rows.push({
                key: `${log.id}_0_0`,
                displayNumber: log.receptionNumber,
                baseReceptionNumber: subLotMatch ? subLotMatch[1] : rNum,
                log: log,
                parcel: null,
                parcelIdx: 0,
                subLot: null,
                subLotIdx: -1,
                isSubLot: !!subLotMatch
            });
            return rows;
        }

        // 첫 번째 필지 첫 작물이 '필지', 이후 모든 항목(다른 필지 포함)은 '하위필지'
        // 접수번호에 '-숫자' 패턴이 있으면 (예: 468-1) 전체가 하위필지
        //
        // 화면 번호는 목록·대장과 같이 하위필지 순번으로 센다 (SAMPL-1-203):
        // 상위 작물은 모두 접수번호, 하위필지 작물은 `{접수번호}-{하위필지 순번}`.
        // 전에는 작물마다 +1이라 목록 `5-1`(하위1)이 여기서는 `5-2`·`5-3`이 됐다.
        // ⚠️ `key`(결과 저장 키)·`isSubLot`(필지구분·건너뛰기)은 종전 그대로다 — 번호만 바꾼다.
        const hasSubLotNumber = /^.+-\d+$/.test(String(log.receptionNumber || ''));
        let entryCounter = 0; // isSubLot 판정용 (0=첫 필지 첫 작물)
        for (let pi = 0; pi < log.parcels.length; pi++) {
            const parcel = log.parcels[pi];
            // ⚠️ `parcel.crops || [...]`이면 **빈 배열이 truthy라 폴백이 안 걸린다.**
            //    작물을 전부 하위필지로 배정한 필지가 그 모양이 되는데(SAMPL-1-161),
            //    그러면 루프가 0회 돌아 **대표 지번 행이 통째로 사라지고**
            //    `entryCounter`가 0에 머물러 첫 하위필지가 `-0`을 받는다
            //    (적대적 검증이 실제 `buildFlatRows`로 실측).
            //    바로 아래 하위필지 쪽(`:522`)은 이미 length를 본다 — 규칙을 맞춘다.
            const crops = (parcel.crops && parcel.crops.length > 0)
                ? parcel.crops
                : [{ name: '', area: '', code: '' }];

            for (let ci = 0; ci < crops.length; ci++) {
                rows.push({
                    key: `${log.id}_${pi}_c${ci}`,
                    displayNumber: log.receptionNumber,
                    log: log,
                    parcel: parcel,
                    parcelIdx: pi,
                    crop: crops[ci],
                    cropIdx: ci,
                    subLot: null,
                    subLotIdx: -1,
                    isSubLot: hasSubLotNumber || entryCounter > 0
                });
                entryCounter++;
            }

            // 하위필지 (실제 하위 지번)
            if (parcel.subLots) {
                for (let si = 0; si < parcel.subLots.length; si++) {
                    // string 형식으로 저장된 subLot 정규화
                    const rawSub = parcel.subLots[si];
                    const sub = typeof rawSub === 'string'
                        ? { lotAddress: rawSub, crops: [] }
                        : rawSub;
                    const subCrops = (sub.crops && sub.crops.length > 0) ? sub.crops : [{ name: '', area: '', code: '' }];

                    for (let sci = 0; sci < subCrops.length; sci++) {
                        rows.push({
                            key: `${log.id}_${pi}_s${si}_c${sci}`,
                            displayNumber: window.SubLotIdentity.subLotNumber(log.receptionNumber, si),
                            log: log,
                            parcel: parcel,
                            parcelIdx: pi,
                            crop: subCrops[sci],
                            cropIdx: sci,
                            subLot: sub,
                            subLotIdx: si,
                            isSubLot: true
                        });
                        entryCounter++;
                    }
                }
            }
        }
        return rows;
    }

    // ========================================
    // 렌더링
    // ========================================

    render() {
        if (!this.tableBody) return;
        const editing = this.captureEditingCell();
        this._fpCache = null;

        if (this.flatRows.length === 0) {
            this.replaceRows(() => { this.tableBody.innerHTML = ''; });
            if (this.emptyState) this.emptyState.style.display = 'flex';
            if (this.recordCount) this.recordCount.textContent = '0건';
            if (editing) this.restoreEditingCell(editing);
            return;
        }

        if (this.emptyState) this.emptyState.style.display = 'none';
        if (this.recordCount) this.recordCount.textContent = `${this.flatRows.length}건`;

        const fragment = document.createDocumentFragment();

        for (let ri = 0; ri < this.flatRows.length; ri++) {
            const row = this.flatRows[ri];
            const tr = this.createTableRow(row, ri);
            fragment.appendChild(tr);
        }

        this.replaceRows(() => {
            this.tableBody.innerHTML = '';
            this.tableBody.appendChild(fragment);
        });
        if (editing) this.restoreEditingCell(editing);

        // 기존 검정결과 범위 검증
        this.validateAllRanges();
    }

    /**
     * 행을 갈아 끼운다. 입력 중인 칸을 떼어 내면 blur가 나는데, 그 칸이 들고 있던 키는 다른 창이
     * 결과를 옮긴 뒤라면 다른 작물의 자리일 수 있다 — 그때 저장하면 남의 결과를 덮는다(SAMPL-1-202 실측).
     * 그래서 이 동안의 blur는 저장하지 않고, 입력은 restoreEditingCell이 새 칸으로 옮긴다.
     */
    replaceRows(fn) {
        this._replacingRows = true;
        try { fn(); } finally { this._replacingRows = false; }
    }

    /** 레코드 모양(SoilResultRekey.fingerprint)을 렌더 한 번 동안 레코드마다 한 번만 센다 */
    logFingerprint(log) {
        if (!this._fpCache) this._fpCache = new Map();
        if (!this._fpCache.has(log)) this._fpCache.set(log, window.SoilResultRekey.fingerprint(log));
        return this._fpCache.get(log);
    }

    /** 커서가 있는 결과 칸과 그 안의 글자·커서 위치 (아직 저장 전일 수 있다) */
    captureEditingCell() {
        const td = document.activeElement;
        const meta = td && this.tableBody?.contains(td) ? td._editMeta : null;
        if (!meta) return null;
        let caret = null;
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && td.contains(sel.anchorNode)) {
            const r = sel.getRangeAt(0);
            const pre = document.createRange();
            pre.selectNodeContents(td);
            pre.setEnd(r.startContainer, r.startOffset);
            const start = pre.toString().length;
            caret = { start, end: start + r.toString().length };
        }
        return { ...meta, text: td.textContent, caret };
    }

    /**
     * 다시 그린 표에서 같은 작물의 칸을 찾아 입력 중이던 글자와 커서를 되돌린다.
     * 어느 작물인지는 옮긴 기록으로만 확정한다(traceKey). 확정하지 못하면 글자를 다른 행에 붙이지 않고 알린다.
     */
    restoreEditingCell(ed) {
        const t = this.traceEdit(ed, window.SoilResultRekey.readMoves(this.selectedYear), this.sampleLogs);
        const i = t ? this.flatRows.findIndex(r => r.key === t.key) : -1;
        const td = i >= 0 ? this.tableBody.querySelector(`td[data-row="${i}"][data-field="${ed.field}"]`) : null;
        const dirty = ed.text.trim() !== ed.orig.trim();
        if (!td) {
            if (dirty) this.toastDroppedEdit(ed);
            return;
        }
        if (dirty) td.textContent = ed.text;
        td.focus();
        td._editMeta.orig = ed.orig;   // 아직 저장하지 않은 입력 — 기준은 처음 칸에 들어왔을 때 값
        const sel = window.getSelection();
        if (!sel) return;
        const range = document.createRange();
        const node = td.firstChild;
        if (node && node.nodeType === Node.TEXT_NODE && ed.caret) {
            const len = node.textContent.length;
            range.setStart(node, Math.min(ed.caret.start, len));
            range.setEnd(node, Math.min(ed.caret.end, len));
        } else {
            range.selectNodeContents(td);
            range.collapse(false);
        }
        sel.removeAllRanges();
        sel.addRange(range);
    }

    createTableRow(row, rowIdx) {
        const tr = document.createElement('tr');
        const result = this.testResults[row.key] || {};

        tr.setAttribute('data-log-id', row.log.id);
        if (row.isSubLot) tr.classList.add('sublot-row');
        if (row.log.isComplete) tr.classList.add('row-completed');

        const isChecked = this.selectedKeys.has(row.key);

        // 체크박스
        const tdCheck = document.createElement('td');
        tdCheck.className = 'col-checkbox sticky-col';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = isChecked;
        cb.addEventListener('change', () => {
            if (cb.checked) {
                this.selectedKeys.add(row.key);
            } else {
                this.selectedKeys.delete(row.key);
            }
            this.updateSelectAllState();
        });
        tdCheck.appendChild(cb);
        tr.appendChild(tdCheck);

        // 접수번호
        const tdNum = document.createElement('td');
        tdNum.className = 'col-num sticky-col';
        tdNum.textContent = row.displayNumber || row.log.receptionNumber || '';
        // 한 시료 묶음 표시 (SAMPL-1-200) — 결과가 함께 바뀌는 이유를 화면에서 알 수 있게
        const bundle = this._bundleIndex?.get(window.SampleBundle.bundleIdOf(row.log));
        if (bundle) {
            tdNum.title = `한 시료로 묶음 ${bundle.label} — 검정결과가 함께 입력됩니다`;
            tdNum.classList.add('is-bundled');
            tdNum.dataset.bundle = bundle.label;
        }
        tr.appendChild(tdNum);

        // 성명
        const tdName = document.createElement('td');
        tdName.className = 'col-name sticky-col';
        tdName.textContent = row.log.name || '';
        tr.appendChild(tdName);

        // 필지주소
        const tdAddr = document.createElement('td');
        tdAddr.className = 'col-address sticky-col';
        if (row.isSubLot && row.subLot) {
            tdAddr.textContent = row.subLot.lotAddress || '';
            tdAddr.classList.add('sublot-indent');
        } else if (row.parcel) {
            tdAddr.textContent = row.parcel.lotAddress || '';
        }
        tr.appendChild(tdAddr);

        // 작물
        const tdCrop = document.createElement('td');
        tdCrop.className = 'col-crop sticky-col';
        tdCrop.textContent = row.crop?.name || '';
        tr.appendChild(tdCrop);

        // 경지구분
        const tdCat = document.createElement('td');
        tdCat.className = 'col-category sticky-col';
        tdCat.textContent = (row.parcel?.category || row.log.subCategory || '');
        tr.appendChild(tdCat);

        // 용도
        const tdPurpose = document.createElement('td');
        tdPurpose.className = 'col-purpose sticky-col';
        tdPurpose.textContent = (row.parcel?.purpose || row.log.purpose || '');
        tr.appendChild(tdPurpose);

        // 면적 (평→㎡ 변환)
        const tdArea = document.createElement('td');
        tdArea.className = 'col-area sticky-col';
        let displayArea = row.crop?.area || '';
        if (displayArea && row.crop?.unit === 'pyeong') {
            const parsed = parseFloat(displayArea);
            if (!isNaN(parsed)) displayArea = Math.round(parsed * PYEONG_TO_SQM);
        }
        tdArea.textContent = displayArea;
        tr.appendChild(tdArea);

        // 접수일자
        const tdDate = document.createElement('td');
        tdDate.className = 'col-date sticky-col';
        tdDate.textContent = row.log.date || '';
        tr.appendChild(tdDate);

        // 경지구분/작물에 따라 필수 입력 필드 결정
        const requiredFields = this.getRequiredFields(
            row.parcel?.category || row.log.subCategory || '',
            row.crop?.name || ''
        );

        // 검정 결과 필드들 (편집 가능)
        for (let ci = 0; ci < this.resultFields.length; ci++) {
            const field = this.resultFields[ci];
            const td = document.createElement('td');
            const isRequired = requiredFields.has(field);
            const isHidden = this.hiddenFields.has(field) && !this.showAllColumns;
            td.className = `col-result editable-cell${isRequired ? ' required-field' : ''}${isHidden ? ' hideable-col hidden' : this.hiddenFields.has(field) ? ' hideable-col' : ''}`;
            td.setAttribute('data-row', rowIdx);
            td.setAttribute('data-col', ci);
            td.setAttribute('data-field', field);
            td.contentEditable = true;
            td.textContent = result[field] || '';
            td._editMeta = { key: row.key, field, year: this.selectedYear, logId: row.log?.id, fp: this.logFingerprint(row.log),
                seen: this._loadedMoveIds || new Set(), orig: td.textContent, display: row.displayNumber || '', cropName: row.crop?.name || '' };

            // 포커스 이벤트
            td.addEventListener('focus', () => {
                this.focusedCell = { rowIdx, colIdx: ci };
                td.classList.add('focused');
                td._editMeta.orig = td.textContent;   // 다시 그려도 입력이 있었는지 가리는 기준 (restoreEditingCell)
            });
            td.addEventListener('blur', () => {
                td.classList.remove('focused');
                this.focusedCell = null;  // M-3: 포커스 해제 시 초기화
                if (this._replacingRows) return;  // 다시 그리느라 떼어 낸 칸 — replaceRows 참조
                if (this._reloadPending) {
                    // 다른 창의 변경을 아직 다시 읽지 않았다 — 이 칸의 키가 이미 다른 작물 자리일 수 있다.
                    // 다시 읽은 뒤 옮긴 기록으로 자리를 찾아 쓴다 (reloadFromOtherWindow)
                    if (!this._heldEdits) this._heldEdits = [];
                    this._heldEdits.push({ ...td._editMeta, text: td.textContent, caret: null });
                    return;
                }
                this.handleCellEdit(row.key, field, td.textContent.trim());
            });

            // Enter 키로 아래 셀로 이동
            td.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    td.blur();
                    this.moveFocus(rowIdx + 1, ci, 1);
                } else if (e.key === 'Tab') {
                    e.preventDefault();
                    td.blur();
                    if (e.shiftKey) {
                        this.moveFocusResult(rowIdx, ci - 1, -1);
                    } else {
                        this.moveFocusResult(rowIdx, ci + 1, 1);
                    }
                }
            });

            tr.appendChild(td);
        }

        return tr;
    }

    moveFocus(rowIdx, colIdx, direction = 1) {
        // 다음 행/열로 포커스 이동
        if (colIdx >= this.resultFields.length) {
            colIdx = 0;
            rowIdx++;
        }
        if (colIdx < 0) {
            colIdx = this.resultFields.length - 1;
            rowIdx--;
        }
        if (rowIdx < 0 || rowIdx >= this.flatRows.length) return;

        // 숨김 컬럼 건너뛰기 — while 루프로 스택 오버플로우 방지
        while (!this.showAllColumns && this.hiddenFields.has(this.resultFields[colIdx])) {
            colIdx += direction;
            if (colIdx >= this.resultFields.length) { colIdx = 0; rowIdx++; }
            if (colIdx < 0) { colIdx = this.resultFields.length - 1; rowIdx--; }
            if (rowIdx < 0 || rowIdx >= this.flatRows.length) return;
        }

        const cell = this.tableBody?.querySelector(
            `td[data-row="${rowIdx}"][data-col="${colIdx}"]`
        );
        if (cell) {
            cell.focus();
            // 텍스트 선택
            const range = document.createRange();
            range.selectNodeContents(cell);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        }
    }

    /**
     * Tab 키 전용 포커스 이동
     * - 이동 범위: pH(index 3) ~ cec(index 13)
     * - cec에서 Tab → 다음 행의 pH
     * - isSubLot=true 행은 건너뜀 (syncToSiblings가 값 복사 담당)
     */
    moveFocusResult(rowIdx, colIdx, direction = 1) {
        const START_COL = this.resultFields.indexOf('pH');   // 3
        const END_COL   = this.resultFields.indexOf('cec');  // 13
        // 최대 반복 횟수: 전체 행 × 범위 열 수 (무한루프 방지)
        const maxIter = (this.flatRows.length + 1) * (END_COL - START_COL + 2);
        let iter = 0;

        while (iter++ < maxIter) {
            // 열 범위 벗어나면 행 이동
            if (direction >= 0 && colIdx > END_COL) {
                colIdx = START_COL;
                rowIdx++;
            } else if (direction < 0 && colIdx < START_COL) {
                colIdx = END_COL;
                rowIdx--;
            }

            if (rowIdx < 0 || rowIdx >= this.flatRows.length) return;

            // isSubLot 행 건너뛰기
            if (this.flatRows[rowIdx]?.isSubLot) {
                rowIdx += direction;
                colIdx = direction >= 0 ? START_COL : END_COL;
                continue;
            }

            // 숨김 컬럼 건너뛰기
            if (!this.showAllColumns && this.hiddenFields.has(this.resultFields[colIdx])) {
                colIdx += direction;
                continue;
            }

            // 유효한 셀 발견 → 포커스 이동
            const cell = this.tableBody?.querySelector(
                `td[data-row="${rowIdx}"][data-col="${colIdx}"]`
            );
            if (cell) {
                cell.focus();
                const range = document.createRange();
                range.selectNodeContents(cell);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            }
            return;
        }
    }

    handleCellEdit(key, field, value) {
        if (!this.testResults[key]) {
            this.testResults[key] = {};
        }
        let sanitized = value.slice(0, window.SampleConstants?.VALIDATION?.MAX_CELL_INPUT_LENGTH ?? 200);

        // 최소값 미만/음수 입력 시 min으로 자동 보정
        const range = this.fieldRanges[field];
        if (range && sanitized.trim() !== '') {
            const num = parseFloat(sanitized);
            if (!isNaN(num) && num < range.min) {
                const original = num;
                sanitized = String(range.min);
                const rowIdx = this.flatRows.findIndex(r => r.key === key);
                const colIdx = this.resultFields.indexOf(field);
                const cell = this.tableBody?.querySelector(`td[data-row="${rowIdx}"][data-col="${colIdx}"]`);
                if (cell && cell.textContent !== sanitized) {
                    cell.textContent = sanitized;
                }
                const unitText = range.unit ? ` ${range.unit}` : '';
                if (window.showToast) {
                    window.showToast(`ℹ️ ${range.label}: ${original}${unitText} → 최소값 ${range.min}${unitText}으로 보정됨`, 'info');
                }
            }
        }

        this.testResults[key][field] = sanitized;
        this.syncToSiblings(key, field, sanitized);
        this.saveTestResults();

        // 범위 검증
        this.validateFieldRange(key, field, sanitized);
    }

    validateFieldRange(key, field, value) {
        const range = this.fieldRanges[field];
        if (!range) return; // 범위가 정의되지 않은 필드는 스킵

        // 해당 셀 찾기
        const rowIdx = this.flatRows.findIndex(r => r.key === key);
        const colIdx = this.resultFields.indexOf(field);
        const cell = this.tableBody?.querySelector(`td[data-row="${rowIdx}"][data-col="${colIdx}"]`);

        if (!value || value.trim() === '') {
            // 빈 값이면 경고 제거
            if (cell) cell.classList.remove('out-of-range');
            return;
        }

        const num = parseFloat(value);
        if (isNaN(num)) {
            if (cell) cell.classList.remove('out-of-range');
            return;
        }

        const unitText = range.unit ? ` ${range.unit}` : '';

        if (num < range.min || num > range.max) {
            // 범위 초과
            if (cell) cell.classList.add('out-of-range');
            if (window.showToast) window.showToast(`⚠️ ${range.label}: ${num}${unitText} → 입력 범위 ${range.min} ~ ${range.max}${unitText}`, 'warning');
        } else {
            // 범위 내
            if (cell) cell.classList.remove('out-of-range');
        }
    }

    validateAllRanges() {
        for (const [key, result] of Object.entries(this.testResults)) {
            for (const field of Object.keys(this.fieldRanges)) {
                if (result[field]) {
                    this.validateFieldRange(key, field, result[field]);
                }
            }
        }
    }

    /**
     * 검정결과를 함께 쓰는 행에 값을 복사한다 — 판정은 SampleBundle.isResultSibling 하나다.
     *  - 같은 레코드, 같은 본번(468, 468-1) + 같은 경지구분 (SAMPL-1-178)
     *  - 같은 「한 시료 묶음」(sampleBundleId) + 같은 경지구분 (SAMPL-1-200). groupId는 보지 않는다.
     * 화면에 없는 행(토양 목록에서 일부만 골라 연 경우)에는 같은 묶음에만 복사한다 —
     * 동명이번호를 목록에서 골라 구분했는데 본번만 같은 다른 접수에 쓰면 안 된다.
     */
    siblingRowsOf(row) {
        if (!row) return [];
        const SB = window.SampleBundle;
        const visible = new Set((this.flatRows || []).map(r => r.key));
        const bundle = SB.bundleIdOf(row.log);
        return (this.allRows || this.flatRows).filter(r => {
            if (r.key === row.key || !SB.isResultSibling(row.log, r.log)) return false;
            return visible.has(r.key) || r.log === row.log || (bundle !== '' && SB.bundleIdOf(r.log) === bundle);
        });
    }

    /**
     * 도구바 일괄 입력(검정일·용도구분)도 직접 입력처럼 결과 형제에 쓴다 (SAMPL-1-201).
     * 화면 행만 고치면 숨은 묶음 형제가 옛 값을 지켜, 다시 열 때 빈 칸 채우기가 지운 값을 되살린다.
     * 빈 값은 결과가 있는 행에만 쓴다(빈 항목을 새로 만들지 않는다).
     */
    setResultWithSiblings(row, field, value) {
        for (const r of [row, ...this.siblingRowsOf(row)]) {
            if (!this.testResults[r.key]) {
                if (value === '') continue;
                this.testResults[r.key] = {};
            }
            this.testResults[r.key][field] = value;
        }
    }

    syncToSiblings(key, field, value) {
        const editedRow = (this.allRows || this.flatRows).find(r => r.key === key);
        if (!editedRow) return;
        const siblingRows = this.siblingRowsOf(editedRow);
        for (const sibling of siblingRows) {
            if (!this.testResults[sibling.key]) {
                this.testResults[sibling.key] = {};
            }
            this.testResults[sibling.key][field] = value;
        }
        this.updateSiblingCells(siblingRows, field, value);
    }

    /**
     * 묶음 안의 빈 칸을 묶음 값으로 채운다 (SAMPL-1-200).
     * 결과를 입력한 뒤 그룹 수정으로 묶음에 넣은 지번은 복사를 받은 적이 없어 비어 있다.
     * 값이 하나로 모이는 칸만 채우고, 서로 다른 값이 있는 칸은 건드리지 않고 알린다(덮어쓰지 않는다).
     * 경지구분이 섞인 묶음은 아무것도 채우지 않고 field 'landClass1' 충돌로 알린다.
     * @returns {{filled: number, conflicts: Array<{label: string, field: string}>}}
     */
    reconcileBundleResults() {
        const out = { filled: 0, conflicts: [] };
        const SB = window.SampleBundle;
        const rows = this.allRows || [];
        const byBundle = new Map();
        rows.forEach(r => {
            const id = SB.bundleIdOf(r.log);
            if (!id) return;
            if (!byBundle.has(id)) byBundle.set(id, []);
            byBundle.get(id).push(r);
        });
        byBundle.forEach((bundleRows) => {
            const label = SB.labelOf([...new Set(bundleRows.map(r => r.log))]);
            // 직접 입력과 같은 경계: 경지구분이 섞인 묶음은 손상된 자료로 보고 채우지 않는다
            if (new Set(bundleRows.map(r => SB.landClassOf(r.log))).size > 1) {
                out.conflicts.push({ label, field: 'landClass1' });
                return;
            }
            for (const field of this.resultFields) {
                const values = new Set();
                bundleRows.forEach(r => {
                    const v = (this.testResults[r.key] || {})[field];
                    if (v != null && String(v).trim() !== '') values.add(String(v));
                });
                if (values.size === 0) continue;
                if (values.size > 1) { out.conflicts.push({ label, field }); continue; }
                const [only] = values;
                bundleRows.forEach(r => {
                    const cur = (this.testResults[r.key] || {})[field];
                    if (cur != null && String(cur).trim() !== '') return;
                    if (!this.testResults[r.key]) this.testResults[r.key] = {};
                    this.testResults[r.key][field] = only;
                    out.filled++;
                });
            }
        });
        return out;
    }

    updateSiblingCells(siblingRows, field, value) {
        const siblingKeys = new Set(siblingRows.map(r => r.key));
        for (let i = 0; i < this.flatRows.length; i++) {
            if (siblingKeys.has(this.flatRows[i].key)) {
                const row = this.tableBody?.querySelectorAll('tr')[i];
                if (row) {
                    const cell = row.querySelector(`[data-field="${field}"]`);
                    if (cell && cell !== document.activeElement) {
                        cell.textContent = value;
                    }
                }
            }
        }
    }

    // ========================================
    // 붙여넣기 처리
    // ========================================

    handlePaste(event) {
        if (!this.focusedCell) return;

        const activeEl = document.activeElement;
        if (!activeEl || !activeEl.classList.contains('editable-cell')) return;

        event.preventDefault();
        if (this.blockedByPendingReload()) return;

        const clipData = event.clipboardData || window.clipboardData;
        const text = clipData.getData('text/plain');
        if (!text) return;

        const rows = text.split(/\r?\n/).filter(r => r.length > 0);
        let startRow = this.focusedCell.rowIdx;
        let startCol = this.focusedCell.colIdx;

        let pastedCount = 0;

        for (let ri = 0; ri < rows.length; ri++) {
            const targetRow = startRow + ri;
            if (targetRow >= this.flatRows.length) break;

            const cols = rows[ri].split('\t');
            for (let ci = 0; ci < cols.length; ci++) {
                const targetCol = startCol + ci;
                if (targetCol >= this.resultFields.length) break;

                const field = this.resultFields[targetCol];
                const value = cols[ci].trim().slice(0, window.SampleConstants?.VALIDATION?.MAX_CELL_INPUT_LENGTH ?? 200);
                const rowKey = this.flatRows[targetRow].key;

                if (!this.testResults[rowKey]) {
                    this.testResults[rowKey] = {};
                }
                this.testResults[rowKey][field] = value;
                this.syncToSiblings(rowKey, field, value);

                // UI 업데이트
                const cell = this.tableBody?.querySelector(
                    `td[data-row="${targetRow}"][data-col="${targetCol}"]`
                );
                if (cell) {
                    cell.textContent = value;
                    cell.classList.add('paste-highlight');
                    setTimeout(() => cell.classList.remove('paste-highlight'), 1500);
                }
                pastedCount++;
            }
        }

        this.saveTestResults().then(ok => {
            if (ok && pastedCount > 0) window.showToast?.(`${pastedCount}개 셀에 데이터를 붙여넣었습니다.`, 'success');
        });
    }

    handleKeydown(e) {
        // Arrow key navigation in editable cells
        const activeEl = document.activeElement;
        if (!activeEl || !activeEl.classList.contains('editable-cell')) return;

        if (!this.focusedCell) return;

        const { rowIdx, colIdx } = this.focusedCell;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            activeEl.blur();
            this.moveFocus(rowIdx + 1, colIdx);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            activeEl.blur();
            this.moveFocus(rowIdx - 1, colIdx);
        } else if (e.key === 'ArrowLeft') {
            // 좌우도 상하와 동일하게 인접 셀로 이동(무조건 네비게이션).
            // direction=-1: 숨김 컬럼 스킵 방향을 왼쪽으로.
            e.preventDefault();
            activeEl.blur();
            this.moveFocus(rowIdx, colIdx - 1, -1);
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            activeEl.blur();
            this.moveFocus(rowIdx, colIdx + 1, 1);
        }
    }

    // ========================================
    // 전체 선택 / 일괄 적용
    // ========================================

    toggleSelectAll(checked) {
        this.selectedKeys.clear();
        if (checked) {
            for (const row of this.flatRows) {
                this.selectedKeys.add(row.key);
            }
        }
        // UI 업데이트
        const checkboxes = this.tableBody?.querySelectorAll('input[type="checkbox"]');
        checkboxes?.forEach(cb => { cb.checked = checked; });
        this.updateSelectAllState();
    }

    updateSelectAllState() {
        if (this.selectAllCheckbox) {
            this.selectAllCheckbox.checked =
                this.flatRows.length > 0 && this.selectedKeys.size === this.flatRows.length;
            this.selectAllCheckbox.indeterminate =
                this.selectedKeys.size > 0 && this.selectedKeys.size < this.flatRows.length;
        }
    }

    applyBulkValues() {
        if (this.blockedByPendingReload()) return;
        if (this.selectedKeys.size === 0) {
            if (window.showToast) window.showToast('선택된 항목이 없습니다.', 'warning');
            return;
        }

        const testDate = this.bulkTestDateInput?.value || '';
        const usageCode = this.bulkUsageCodeSelect?.value || '0';
        let applied = 0;
        const rowByKey = new Map((this.allRows || this.flatRows).map(r => [r.key, r]));

        for (const key of this.selectedKeys) {
            const row = rowByKey.get(key);
            if (!row) continue;
            if (testDate) this.setResultWithSiblings(row, 'testDate', testDate);
            this.setResultWithSiblings(row, 'usageCode', usageCode);
            applied++;
        }

        const saved = this.saveTestResults();
        this.render();
        saved.then(ok => ok && window.showToast?.(`${applied}건에 일괄 적용했습니다.`, 'success'));
    }

    // ========================================
    // 컬럼 표시/숨김
    // ========================================

    toggleHiddenColumns() {
        this.showAllColumns = !this.showAllColumns;
        this.applyColumnVisibility();

        const btn = this.toggleColumnsBtn;
        if (btn) {
            const icon = btn.querySelector('.material-icons-outlined');
            const label = btn.querySelector('.util-btn-label');
            if (icon) icon.textContent = this.showAllColumns ? 'visibility_off' : 'visibility';
            if (label) label.textContent = this.showAllColumns ? '간략보기' : '전체보기';
        }
    }

    applyColumnVisibility() {
        const allHideable = document.querySelectorAll('.hideable-col');
        allHideable.forEach(el => {
            if (this.showAllColumns) {
                el.classList.remove('hidden');
            } else {
                el.classList.add('hidden');
            }
        });
    }

    // ========================================
    // 주소 파싱
    // ========================================

    /**
     * 필지 주소를 시도/시군구/읍면동/리/지번으로 파싱
     * "경상북도 봉화군 봉화읍 문단리 699-2" 형식
     */
    parseLotAddress(lotAddress) {
        const result = {
            sido: '', sigungu: '', eupmyeondong: '', ri: '',
            isMountain: false, jibun1: '', jibun2: ''
        };

        if (!lotAddress || lotAddress === '-') return result;

        const parts = lotAddress.trim().split(/\s+/);
        let idx = 0;

        // 시도 목록은 address-parser.js SSOT(window.SIDO_LIST) 재사용
        const sidoList = window.SIDO_LIST || [
            '서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시',
            '대전광역시', '울산광역시', '세종특별자치시', '경기도', '강원특별자치도',
            '강원도', '충청북도', '충청남도', '전라북도', '전북특별자치도',
            '전라남도', '경상북도', '경상남도', '제주특별자치도'
        ];
        // 시군구 → 시도 추론 (모듈 상수 + bonghwaData.js 동적 반영)
        const sigunguToSido = { ...SIGUNGU_TO_SIDO };
        if (window.REGION_NAMES) {
            Object.values(window.REGION_NAMES).forEach(sg => { sigunguToSido[sg] = '경상북도'; });
        }
        // 「경북」 같은 약칭도 시도다 (SAMPL-1-230 감사 15) — 못 알아보면 뒤 칸이 전부 비고 본번에 「경북」이 들어갔다
        const sido = window.expandSido ? window.expandSido(parts[idx] || '') : parts[idx];
        if (idx < parts.length && sidoList.includes(sido)) {
            result.sido = sido;
            idx++;
        }

        // 시군구 (시도가 없이 시군구로 시작하는 경우도 처리)
        if (idx < parts.length && /(시|군|구)$/.test(parts[idx])) {
            result.sigungu = parts[idx];
            // 시도가 없으면 매핑 테이블로 추론
            if (!result.sido) result.sido = sigunguToSido[parts[idx]] || '';
            idx++;
            // 이중 구 (예: 성남시 분당구)
            if (idx < parts.length && /구$/.test(parts[idx])) {
                result.sigungu += ' ' + parts[idx];
                idx++;
            }
        }

        // 읍면동
        if (idx < parts.length && /(읍|면|동)$/.test(parts[idx])) {
            result.eupmyeondong = parts[idx];
            idx++;
        }

        // 리 (선택적) - "봉화읍-문단리" 형식에서 실제 리명만 추출
        if (idx < parts.length && /리$/.test(parts[idx])) {
            const riPart = parts[idx];
            const dashIdx = riPart.indexOf('-');
            result.ri = dashIdx >= 0 ? riPart.slice(dashIdx + 1) : riPart;
            idx++;
        }

        // 산 여부 — 「산 12-3」과 붙여 쓴 「산12-3」 둘 다
        if (idx < parts.length && parts[idx] === '산') {
            result.isMountain = true;
            idx++;
        } else if (idx < parts.length && /^산\d/.test(parts[idx])) {
            result.isMountain = true;
            parts[idx] = parts[idx].slice(1);
        }

        // 지번 (예: 699-2, 699, 699-2번지)
        if (idx < parts.length) {
            const jibunStr = parts[idx].replace(/번지$/, '');
            const jibunParts = jibunStr.split('-');
            result.jibun1 = jibunParts[0] || '';
            result.jibun2 = jibunParts[1] || '';
        }

        return result;
    }

    // ========================================
    // 용도구분/경지구분 변환
    // ========================================

    /**
     * 용도구분 문자열 → 흙토람 코드 변환
     */
    getUsageCode(purpose, resultUsageCode, bulkValue) {
        // 검정 결과에 개별 지정된 용도구분이 있으면 우선
        if (resultUsageCode !== undefined && resultUsageCode !== '') {
            return resultUsageCode;
        }
        // 네비게이션 바 용도구분 선택값 사용
        if (bulkValue !== undefined && bulkValue !== '') {
            return bulkValue;
        }
        // 기본: 일반적인토양검정
        return '0';
    }

    /**
     * 경지구분 → 흙토람 1차 경지구분
     */
    getCategoryCode(subCategory) {
        const map = {
            '논': '논', '밭': '밭', '과수': '과수',
            '시설': '시설', '임야': '임야', '성토': '밭'
        };
        return map[subCategory] || '밭';
    }

    /**
     * 경지구분/작물에 따른 필수 검정 필드 반환
     */
    getRequiredFields(category, cropName) {
        const common = ['pH', 'organicMatter', 'availableP', 'exK', 'exCa', 'exMg', 'ec'];
        if (cropName && cropName.includes('블루베리')) {
            return new Set([...common, 'cec']);
        }
        if (category === '논') {
            return new Set([...common, 'silica']);
        }
        // 밭, 과수, 시설, 임야, 성토 등
        return new Set([...common, 'limeReq']);
    }

    /**
     * 용도(목적) → 흙토람 경지구분 2차
     */
    getCategory2(purpose) {
        const map = {
            '무농약': '무농약', '유기': '유기', 'GAP': 'GAP',
            '저탄소': '저탄소'
        };
        return map[purpose] || '';
    }

    /**
     * 시행전후 결정
     * 용도구분이 0(일반적인토양검정)이면 빈값
     */
    getBeforeAfter(usageCode) {
        if (usageCode === '0' || usageCode === '') return '';
        // bulkBeforeAfterSelect 값('N'/'Y')을 BK3/BL3 범례 표기('전-N'/'후-Y')와 일치시켜 출력
        const v = this.bulkBeforeAfterSelect?.value || 'N';
        return v === 'Y' ? '후-Y' : '전-N';
    }

    // ========================================
    // 흙토람 서식 내보내기
    // ========================================

    async exportToHeuktoram() {
        // 선택된 행만 내보내기 (선택 없으면 전체)
        let targetRows = this.flatRows;
        if (this.selectedKeys.size > 0) {
            targetRows = this.flatRows.filter(r => this.selectedKeys.has(r.key));
        }

        if (targetRows.length === 0) {
            if (window.showToast) window.showToast('내보낼 데이터가 없습니다.', 'warning');
            return;
        }

        if (targetRows.length > 300) {
            if (!confirm(`${targetRows.length}건을 내보냅니다. 흙토람은 300건 이하를 권장합니다. 계속하시겠습니까?`)) {
                return;
            }
        }

        const consentCheck = this.checkOptionalConsent(targetRows);
        if (consentCheck.mixed.length > 0) {
            const list = consentCheck.mixed.join(', ');
            if (!confirm(`시료번호 ${list}: 같은 접수 안에서 흙토람 선택 동의가 행마다 다릅니다.\n흙토람에 올린 동의는 나중에 고칠 수 없습니다. 토양 접수에서 맞춘 뒤 내보내는 것을 권합니다.\n그대로 내보내시겠습니까?`)) {
                return;
            }
        }

        try {
            const wb = XLSX.utils.book_new();
            const wsData = this.buildWorksheetData(targetRows);
            const ws = XLSX.utils.aoa_to_sheet(sanitizeExcelAoa(wsData));

            // 열 너비 설정
            ws['!cols'] = this.getColumnWidths();

            // 3행(대분류), 4행(소분류) 헤더 배경색 + 셀 병합 적용
            this.applyHeaderStyles(ws, wsData);
            this.applyHeaderMerges(ws);

            // 1행(제목)·2행(안내문) 행 높이 설정 — 서식.xlsx 원본 기준
            ws['!rows'] = ws['!rows'] || [];
            // 실물 서식 값 그대로 (2026-12-17 서식, SAMPL-1-196).
            ws['!rows'][0] = { hpt: 31.5 };   // 1행 제목
            ws['!rows'][1] = { hpt: 351 };    // 2행 안내문
            ws['!rows'][2] = { hpt: 33 };     // 3행 헤더
            ws['!rows'][3] = { hpt: 33 };     // 4행 헤더

            // 1행(제목) 셀 스타일: 좌측 정렬 + 굵게 (서식.xlsx 원본 기준)
            const cellA1 = ws['A1'];
            if (cellA1) {
                cellA1.s = {
                    alignment: { horizontal: 'left' },
                    font: { bold: true, sz: 20, name: '맑은 고딕' }
                };
            }
            // 2행(안내문) 셀 스타일: 좌측·중앙 정렬 + wrapText
            const cellA2 = ws['A2'];
            if (cellA2) {
                cellA2.s = {
                    alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
                    // 실물은 굵은 빨강이다(fontId 4 = <b/> + color indexed="10").
                    // 안내문이 눈에 띄어야 사용자가 읽는다.
                    // 아래 구분선도 실물에 있다(borderId 4 = bottom thin).
                    // A1은 borderId 0(없음)이라 우연이 아니다 (SAMPL-1-146).
                    font: { bold: true, sz: 11, color: { rgb: 'FFFF0000' }, name: '맑은 고딕' },
                    border: { bottom: { style: 'thin', color: { rgb: 'FF000000' } } }
                };
            }

            // 실물 서식의 시트명이다. 흙토람 파서가 이름으로 찾을 경우를 대비해 맞춘다.
            // 공익직불제(exportToGongik)는 별개 서식이라 '일괄등록양식' 그대로 둔다.
            XLSX.utils.book_append_sheet(wb, ws, '검정정보일괄입력');

            // xlsx-js-style은 dataValidation을 출력하지 않으므로 JSZip으로 후처리하여
            // 사용자가 엑셀에서 용도구분(F열) 셀을 클릭 시 드롭다운이 나타나도록 함
            const arrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
            const validations = this.buildDataValidations(targetRows.length);
            const patchedBuffer = await this.finalizeXlsxPackage(
                await this.injectDataValidations(arrayBuffer, validations));

            const fileName = `흙토람_토양검정_${this.selectedYear}_${new Date().toISOString().slice(0, 10)}.xlsx`;
            this.downloadBuffer(patchedBuffer, fileName);

            if (window.showToast) {
                window.showToast(`${targetRows.length}건 흙토람 서식으로 내보냈습니다.`, 'success');
                if (consentCheck.nonMobile.length > 0) {
                    window.showToast(`휴대전화(010 11자리)가 아니어서 휴대전화 칸을 비운 시료번호: ${consentCheck.nonMobile.join(', ')}`, 'warning');
                }
            }
        } catch (e) {
            (window.logger?.error || console.error)('흙토람 내보내기 실패:', e);
            if (window.showToast) window.showToast('내보내기에 실패했습니다.', 'error');
        }
    }

    /**
     * 데이터 유효성 검사 규칙 목록 빌드.
     * F(용도구분)·G(시행 재배 전후)·AG(성토여부) 세 열에 목록 검증을 건다.
     *
     * ⚠️ 열 문자를 바꿀 때는 buildWorksheetData의 헤더 위치와 반드시 맞출 것.
     *    어긋나면 showErrorMessage="1" 때문에 사용자가 그 칸에 값을 넣지 못한다 —
     *    분리 저장소에서 실제로 시료번호·암모니아태질소 입력이 막혔던 전례가 있다.
     */
    buildDataValidations(dataRowCount) {
        if (dataRowCount <= 0) return [];
        const startRow = 5;
        // 실물은 열 전체를 검증한다(F3:F1048576 등). 데이터 행 수로 끊으면 사용자가
        // 엑셀에서 행을 덧붙였을 때 그 행에는 드롭다운도 오입력 차단도 없다.
        // 실물은 열별로 미세하게 다르다 — F는 3행부터, G는 65525에서 끝,
        // AG는 3행부터다. 우리는 5행부터 균일하게 둔다.
        // endRow는 실물보다 넓지만 startRow는 좁다(헤더행 제외) — 사용자가 헤더에
        // 입력하지 않으므로 무해한 단순화다. "상위집합"이 아니다 (SAMPL-1-145).
        const endRow = 1048576;
        return [
            {
                // F열: 용도구분 코드
                sqref: `F${startRow}:F${endRow}`,
                options: ['일반적인토양검정-0', '토양개량제 규산-1', '토양개량제 석회질-2', '녹비작물-3']
            },
            {
                // G열: 시행(재배)전후 — BK3='전-N', BL3='후-Y' 범례 텍스트와 동일
                // 빈값 허용(allowBlank=1) — 용도구분 0(일반)일 때 사용 안 함
                sqref: `G${startRow}:G${endRow}`,
                options: ['전-N', '후-Y']
            },
            {
                // AG열: 성토여부. 2026-12-17 서식에서 U는 경작자 주소(시도)가 됐다 — U에 남기면 시도 입력이 막힌다
                sqref: `AG${startRow}:AG${endRow}`,
                options: ['미해당', '해당']
            }
        ];
    }

    /**
     * xlsx 파일은 ZIP 컨테이너이므로 JSZip으로 sheet XML을 풀어
     * <dataValidations> XML을 직접 삽입한 뒤 재압축한다.
     * SheetJS Community/xlsx-js-style이 dataValidation 출력을 지원하지 않아 사용.
     */
    async injectDataValidations(arrayBuffer, validations) {
        if (!validations || validations.length === 0) return arrayBuffer;
        const JSZip = window.JSZip;
        if (!JSZip) {
            (window.logger?.warn || console.warn)('JSZip 미사용. 드롭다운 적용 생략.');
            return arrayBuffer;
        }

        const zip = await JSZip.loadAsync(arrayBuffer);
        const sheetXmlPath = 'xl/worksheets/sheet1.xml';
        const sheetFile = zip.file(sheetXmlPath);
        if (!sheetFile) return arrayBuffer;

        let xml = await sheetFile.async('string');
        const dvXml = this.buildDataValidationsXml(validations);

        // Excel 스펙: dataValidations는 mergeCells 다음 위치에 와야 함
        if (xml.indexOf('</mergeCells>') !== -1) {
            xml = xml.replace('</mergeCells>', '</mergeCells>' + dvXml);
        } else if (xml.indexOf('</sheetData>') !== -1) {
            xml = xml.replace('</sheetData>', '</sheetData>' + dvXml);
        }

        zip.file(sheetXmlPath, xml);
        return await zip.generateAsync({ type: 'arraybuffer' });
    }

    /**
     * 흙토람이 SheetJS 출력을 「변조된 확장자」로 거부한다(SAMPL-1-186). 시험 이력과 미확인 사항은
     * docs-internal/ai-pm/SAMPL-1-186/SAMPL-1-186-direction.md 한 곳에 둔다.
     * 검증 목록이 비어 재압축이 없는 경로에서도 돈다. 어긋나면 던진다 — 거부를 사용자가 나중에야 안다.
     */
    async finalizeXlsxPackage(arrayBuffer) {
        const JSZip = window.JSZip;
        if (!JSZip) throw new Error('JSZip 미사용: xlsx 포장을 고칠 수 없다');
        const ctName = '[Content_Types].xml';
        const binDefault = /<Default Extension="bin" ContentType="[^"]*binary\.macroEnabled\.main"\/>/g;

        const zip = await JSZip.loadAsync(arrayBuffer);
        const ctFile = zip.file(ctName);
        if (!ctFile) throw new Error(`${ctName} 없음`);
        const out = new JSZip();
        out.file(ctName, (await ctFile.async('string')).replace(binDefault, ''), { createFolders: false });
        for (const name of Object.keys(zip.files)) {
            if (name === ctName) continue;
            const f = zip.files[name];
            if (f.dir) out.folder(name);
            else out.file(name, await f.async('uint8array'), { createFolders: false });
        }

        const result = await out.generateAsync({ type: 'arraybuffer' });
        const check = await JSZip.loadAsync(result);
        const ct = await check.file(ctName).async('string');
        if (Object.keys(check.files)[0] !== ctName || ct.includes('binary.macroEnabled.main')) {
            throw new Error('xlsx 포장 보정 실패: 흙토람이 거부할 수 있는 파일');
        }
        return result;
    }

    /**
     * dataValidations XML 빌드
     * formula1 안의 인라인 목록은 큰따옴표로 감싸고 콤마로 구분 (Excel 스펙).
     * XML 안의 큰따옴표는 &quot;로 이스케이프.
     */
    buildDataValidationsXml(validations) {
        const parts = validations.map(v => {
            const list = v.options.join(',');
            return (
                '<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1"'
                + ` sqref="${v.sqref}">`
                + `<formula1>&quot;${list}&quot;</formula1>`
                + '</dataValidation>'
            );
        });
        return `<dataValidations count="${validations.length}">${parts.join('')}</dataValidations>`;
    }

    /**
     * ArrayBuffer를 Blob으로 변환 후 다운로드
     */
    downloadBuffer(arrayBuffer, fileName) {
        const blob = new Blob([arrayBuffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    /** H열 시료번호 — 작물 분할 접수(321-1)는 기본번호로 묶는다 */
    sampleNumberOf(row) {
        return row.baseReceptionNumber || String(row.log.receptionNumber || '').replace(/-\d+$/, '') || '';
    }

    /**
     * 내보내기 전 선택 동의 점검 (SAMPL-1-198).
     * mixed: 같은 시료번호 안에서 AW가 갈린 번호 — 단건 수정이 그룹 중 한 건만 바꾸면 생긴다. 어느 쪽이 맞는지 몰라 고치지 않는다.
     * nonMobile: 동의했지만 010 11자리가 아니어서 AU를 비운 번호.
     */
    checkOptionalConsent(rows) {
        const consentByNumber = new Map();
        const nonMobile = new Set();
        for (const row of rows) {
            const no = this.sampleNumberOf(row);
            const consent = row.log.heuktoramOptionalConsent === 'Y';
            if (!consentByNumber.has(no)) consentByNumber.set(no, new Set());
            consentByNumber.get(no).add(consent);
            if (consent && !heuktoramMobile(row.log.phoneNumber)) nonMobile.add(no);
        }
        const mixed = [...consentByNumber].filter(([, set]) => set.size > 1).map(([no]) => no);
        return { mixed, nonMobile: [...nonMobile] };
    }

    buildWorksheetData(rows) {
        const data = [];
        const collectYear = this.collectYearInput?.value || this.selectedYear;
        // 흙토람 2026-12-17 서식: 데이터 A~AX(0~49), 빈 열 AY~BF(50~57), 코드 범례 BG~BL(58~63)
        const COLS = 64;

        // 1행: 제목 (A1:AT1 병합)
        const row1 = new Array(COLS).fill('');
        row1[0] = '토양검정 일괄입력 양식';
        data.push(row1);

        // 2행: 안내문 (A2:AT2 병합). 실물에서 예시행 문장만 뺐다 — 우리 파일의 5행은 실제 시료다.
        const row2 = new Array(COLS).fill('');
        row2[0] = "아래 형식과 같이 입력되어야만 일괄입력을 할 수 있습니다. \n"
            + "  - 필지구분은 \"필지\" 또는 \"하위필지\" 로 입력하며, 필수 입력\n"
            + "    * 하위필지는 반드시 대표필지 아래에 연속으로 입력하고 채취년도,경지구분,시료번호,검정대상지 시도 및 시군구 주소를 대표필지와 일치\n"
            + "  - 채취년도는 숫자(4자리)를 입력하며, 필수 입력\n"
            + "  - 분석의뢰일(접수일자)은 숫자(4)-숫자(2)-숫자(2) 형태로 입력하며, 필수 입력\n"
            + "  - 경지구분은 1차와 2차를 나눠 입력하며, 필수 입력\n"
            + "  - 용도구분은 필수 입력하며, 코드를 [일반적인토양검정-0] 선택 시에는 시행(재배) 전후를 선택 하지 마세요.\n"
            + "  - 시료번호는 숫자로 입력하며, 필수 입력\n"
            + "  - 검정 대상지 주소는 시도, 시군구, 읍면동, 리를 나눠 입력하며, 필수 입력\n"
            + "  - 지번구분은 일반은 빈공백으로 산은 산이라고 명시하며 검정대상지번은 지번1과 지번2로 나눠 입력하며, 지번1은 필수 입력, 지번2가 없을 경우 비워놓음\n"
            + "  - 주소매핑여부는 자동으로 체크 됩니다. 작성하지 마세요.\n"
            + "  - 면적의 단위는 ㎡로, 숫자 형태로 입력하며, 필수 입력\n"
            + "  - 토양검정일은 채취년도보다 이후 날짜로 작성, 현재 날짜보다 이전으로 작성, 숫자(4)-숫자(2)-숫자(2) 형태로 입력하며, 필수 입력\n"
            + "  - 작물명 또는 작물코드를 입력할 시에는 작물명 또는 숫자 5자리로 이루어진 작물코드 입력하며, 필수 입력\n"
            + "  - 성토여부는 미해당, 해당으로 입력하며, 필수 입력\n"
            + "  - 화학성 분석값 입력 시 \"유효범위보기\" 참고하여 입력\n"
            + "  - 경작자명~신청인휴대전화번호는 선택사항으로 필요시 입력\n"
            + "  - 농업e지 조회용 개인/법인 정보는 경영체등록번호나 농업인번호 조회가 필요한 경우 입력, 개인(경작자명, 생년월일 모두 입력) 또는 법인(법인번호) 중 한 개의 항목만 입력  * 생년월일은 숫자(8자리), 법인번호는 숫자(13자리)를 입력\n"
            + "  - 생년월일, 법인번호 항목은 조회 목적으로만 사용함 (흙토람에 저장하지 않는 정보임)\n"
            + "  - 신청인 휴대전화번호는 '-' 없이 입력(예:01023456789), 모바일처방서 발급시 필수 입력\n"
            + "  - 개인정보 수집·이용·제공 동의는 동의 시 ‘Y’ 또는 미동의 시 ‘N’으로 입력하며, 필수 입력   ※ 개인정보 수집 이용 제공 동의 내용은 저장 후 수정 불가\n"
            + "    * 흙토람 제공 동의(필수) 미동의시 : 흙토람에 자료 등록 불가,   * 흙토람 제공 동의(선택) 미동의시 : 경작자명, 휴대전화번호, 주소, 경영체등록번호, 농업인번호 등 개인정보 등록 불가\n"
            + "    * 제3자 제공 동의(필수) 미동의시 : 직불제 이행점검, 액비살포비 지원, 친환경 인증심사 등을 위한 관계기관에 연계되지 않아 해당 서비스를 제공받을 수 없음.\n"
            + "\n"
            + "원활한 일괄입력을 위하여 1회당 300건 이하의 자료 입력을 권장드립니다.";
        data.push(row2);

        // 3행: 대분류 헤더
        const row3 = new Array(COLS).fill('');
        row3[0] = " *필지구분";
        row3[1] = " *채취년도";
        row3[2] = "*분석의뢰일\n(접수일자)";
        row3[3] = " *경지구분";   // D3:E3
        row3[5] = "*용도구분";    // F3:G3
        row3[7] = "*시료번호";
        row3[8] = "*대상지 주소"; // I3:L3
        row3[12] = "지번 구분";
        row3[13] = "*지번";       // N3:O3
        row3[15] = "주소매핑여부";
        row3[16] = "기타주소";
        row3[17] = "*면적(㎡)";
        row3[18] = "*토양검정일";
        row3[19] = "경작자명";
        row3[20] = "경작자 주소";             // U3:AB3
        row3[28] = "개인 (농업e지 조회용)";   // AC3:AD3
        row3[30] = "법인 (농업e지 조회용)";   // AE3 (실물도 AE3:AE4를 병합하지 않는다)
        row3[31] = " *작물명 또는\n작물코드";
        row3[32] = "*성토여부";
        row3[33] = "점토함량";
        row3[34] = " pH";
        row3[35] = " 유기물";
        row3[36] = "유효인산";
        row3[37] = "교환성 칼륨";
        row3[38] = "교환성 칼슘";
        row3[39] = "교환성\n마그네슘";
        row3[40] = "유효규산";
        row3[41] = "전기전도도";
        row3[42] = "석회소요량";
        row3[43] = "질산태질소";
        row3[44] = "양이온\n치환용량";
        row3[45] = "암모니아태\n질소";
        row3[46] = "신청인 휴대전화번호";
        row3[47] = "개인정보 수집 이용 제공 동의"; // AV3:AX3
        // 코드 범례 (BG=58 ~ BL=63) — 실물의 데이터 검증이 참조하는 위치
        row3[58] = "일반적인토양검정-0";
        row3[59] = "토양개량제 규산-1";
        row3[60] = "토양개량제 석회질-2";
        row3[61] = "녹비작물-3";
        row3[62] = "전-N";
        row3[63] = "후-Y";
        data.push(row3);

        // 4행: 소분류 헤더
        const row4 = new Array(COLS).fill('');
        row4[3] = '1차';
        row4[4] = '2차';
        row4[5] = '코드';
        row4[6] = '시행(재배)전후';
        row4[8] = '시도';
        row4[9] = '시군구';
        row4[10] = '읍면동';
        row4[11] = '리';
        row4[13] = '지번1';
        row4[14] = '지번2';
        row4[20] = '시도';
        row4[21] = '시군구';
        row4[22] = '읍면동';
        row4[23] = '도로명';
        row4[24] = '본번';
        row4[25] = '부번';
        row4[26] = '동/층/호';
        row4[27] = '(법정동, 공동주택명)';
        row4[28] = '경작자명';
        row4[29] = '생년월일';
        row4[30] = '법인번호';
        row4[47] = '흙토람 제공 동의(필수)';
        row4[48] = '흙토람 제공 동의(선택)';
        row4[49] = '제3자 \n제공동의(필수)';
        data.push(row4);

        // 5행부터 데이터
        for (const row of rows) {
            const result = this.testResults[row.key] || {};
            const lotAddr = row.isSubLot && row.subLot
                ? (row.subLot.lotAddress || row.parcel?.lotAddress || '')
                : (row.parcel?.lotAddress || '');

            // isMountain 판정: subLot에도 있을 수 있고, parcel에도 있을 수 있음
            let isMountain = false;
            if (row.isSubLot && row.subLot) {
                isMountain = row.subLot.isMountain || false;
            } else if (row.parcel) {
                isMountain = row.parcel.isMountain || false;
            }

            const lotParsed = this.parseLotAddress(lotAddr);
            // parcel-level isMountain이 있으면 사용
            if (isMountain) lotParsed.isMountain = true;

            const category = row.parcel?.category || row.log.subCategory || '';
            const purpose = row.parcel?.purpose || row.log.purpose || '';
            const usageCode = this.getUsageCode(purpose, result.usageCode, this.bulkUsageCodeSelect?.value);
            const soiling = (result.soiling === '해당' || category === '성토') ? '해당' : '미해당';

            const dataRow = new Array(50).fill('');
            dataRow[0] = row.isSubLot ? '하위필지' : '필지';
            dataRow[1] = collectYear;
            dataRow[2] = row.log.date || '';
            // SAMPL-1-84: 경지구분 1차에 실제 landClass1 출력 (soil 방식). 기존엔 '농가의뢰' 하드코딩.
            dataRow[3] = (row.log.landClass1 && String(row.log.landClass1).trim()) || '농가의뢰';
            dataRow[4] = this.getCategoryCode(category);
            const usageLabels = {
                '0': '일반적인토양검정-0',
                '1': '토양개량제 규산-1',
                '2': '토양개량제 석회질-2',
                '3': '녹비작물-3'
            };
            dataRow[5] = usageLabels[usageCode] || '일반적인토양검정-0';
            dataRow[6] = this.getBeforeAfter(usageCode);
            dataRow[7] = this.sampleNumberOf(row);
            dataRow[8] = lotParsed.sido;
            dataRow[9] = lotParsed.sigungu;
            dataRow[10] = lotParsed.eupmyeondong;
            dataRow[11] = lotParsed.ri;
            dataRow[12] = lotParsed.isMountain ? '산' : '';
            dataRow[13] = lotParsed.jibun1;
            dataRow[14] = lotParsed.jibun2;
            dataRow[15] = ''; // 주소매핑여부
            dataRow[16] = row.parcel?.note || ''; // 기타주소
            // 면적: 평 단위면 ㎡로 변환
            let areaM2 = row.crop?.area || '';
            if (areaM2 && row.crop?.unit === 'pyeong') {
                const parsed = parseFloat(areaM2);
                if (!isNaN(parsed)) areaM2 = Math.round(parsed * PYEONG_TO_SQM);
            }
            dataRow[17] = areaM2;
            dataRow[18] = result.testDate || '';
            // [19] 경작자명, [20]~[27] 경작자 주소, [46] 휴대전화는 접수값을 채운다(소유자 결정 2026-12-19).
            // [28]~[30] 농업e지 조회용(생년월일·법인번호)은 범위 밖이라 비운다.
            dataRow[19] = row.log.name || '';
            heuktoramFarmerAddress(row.log).forEach((v, i) => { dataRow[20 + i] = v; });
            dataRow[31] = row.crop?.name || row.crop?.code || '';
            dataRow[32] = soiling;
            dataRow[33] = result.clay || '';
            dataRow[34] = result.pH || '';
            dataRow[35] = result.organicMatter || '';
            dataRow[36] = result.availableP || '';
            dataRow[37] = result.exK || '';
            dataRow[38] = result.exCa || '';
            dataRow[39] = result.exMg || '';
            dataRow[40] = result.silica || '';
            dataRow[41] = result.ec || '';
            dataRow[42] = result.limeReq || '';
            dataRow[43] = result.NO3N || '';
            dataRow[44] = result.cec || '';
            dataRow[45] = result.NH4N || '';
            dataRow[47] = 'Y'; // 흙토람 제공(필수) — N이면 흙토람이 등록하지 않는다
            // 선택 동의(AW)는 토양 접수 폼 라디오가 쓴다(SAMPL-1-198). 정확히 'Y'만 동의.
            // ⚠️ 휴대전화·경작자 정보는 동의와 무관하게 채운다 — 미동의인데 채워지는 어긋남은 소유자 결정 대기.
            dataRow[48] = row.log.heuktoramOptionalConsent === 'Y' ? 'Y' : 'N';
            dataRow[46] = heuktoramMobile(row.log.phoneNumber);
            dataRow[49] = 'Y'; // 제3자 제공(필수)

            data.push(dataRow);
        }

        return data;
    }

    getColumnWidths() {
        const w = [
            { wch: 12 }, // [0]  필지구분
            { wch: 10 }, // [1]  채취년도
            { wch: 20 }, // [2]  분석의뢰일(접수일자)
            { wch: 10 }, // [3]  경지구분 1차
            { wch: 8 },  // [4]  경지구분 2차
            { wch: 20 }, // [5]  용도구분 코드
            { wch: 16 }, // [6]  시행(재배)전후
            { wch: 10 }, // [7]  시료번호
            { wch: 12 }, // [8]  대상지 시도
            { wch: 10 }, // [9]  시군구
            { wch: 10 }, // [10] 읍면동
            { wch: 8 },  // [11] 리
            { wch: 10 }, // [12] 지번 구분
            { wch: 8 },  // [13] 지번1
            { wch: 8 },  // [14] 지번2
            { wch: 14 }, // [15] 주소매핑여부
            { wch: 10 }, // [16] 기타주소
            { wch: 10 }, // [17] 면적(㎡)
            { wch: 14 }, // [18] 토양검정일
            { wch: 10 }, // [19] 경작자명
            { wch: 12 }, // [20] 경작자 주소 시도
            { wch: 10 }, // [21] 시군구
            { wch: 10 }, // [22] 읍면동
            { wch: 12 }, // [23] 도로명
            { wch: 8 },  // [24] 본번
            { wch: 8 },  // [25] 부번
            { wch: 10 }, // [26] 동/층/호
            { wch: 20 }, // [27] (법정동, 공동주택명)
            { wch: 10 }, // [28] 조회용 경작자명
            { wch: 10 }, // [29] 생년월일
            { wch: 14 }, // [30] 법인번호
            { wch: 22 }, // [31] 작물명 또는 작물코드
            { wch: 12 }, // [32] 성토여부
            { wch: 10 }, // [33] 점토함량
            { wch: 6 },  // [34] pH
            { wch: 8 },  // [35] 유기물
            { wch: 10 }, // [36] 유효인산
            { wch: 12 }, // [37] 교환성 칼륨
            { wch: 12 }, // [38] 교환성 칼슘
            { wch: 12 }, // [39] 교환성 마그네슘
            { wch: 10 }, // [40] 유효규산
            { wch: 12 }, // [41] 전기전도도
            { wch: 12 }, // [42] 석회소요량
            { wch: 12 }, // [43] 질산태질소
            { wch: 12 }, // [44] 양이온 치환용량
            { wch: 12 }, // [45] 암모니아태 질소
            { wch: 14 }, // [46] 신청인 휴대전화번호
            { wch: 16 }, // [47] 흙토람 제공 동의(필수)
            { wch: 16 }, // [48] 흙토람 제공 동의(선택)
            { wch: 16 }, // [49] 제3자 제공동의(필수)
        ];
        // [50]~[56] AY~BE: 실물도 보이는 빈 열이다
        for (let c = 50; c <= 56; c++) w.push({ wch: 8 });
        // [57]~[63] BF~BL: 실물은 숨김이다. 안 숨기면 범례를 입력할 데이터 열로 착각한다.
        // 데이터 검증 목록이 같은 값이므로 지우면 안 된다.
        for (let c = 57; c <= 63; c++) w.push({ wch: 12, hidden: true });
        return w;
    }

    /**
     * 엑셀 3행(대분류), 4행(소분류) 헤더에 배경색 적용
     */
    applyHeaderStyles(ws, wsData) {
        const colCount = wsData[0]?.length || 64;

        // 3행 (인덱스 2): 대분류 - 회색 (서식.xlsx 원본 indexed=22 = #C0C0C0)
        const row3Style = {
            fill: { fgColor: { rgb: 'C0C0C0' } },
            font: { bold: true, sz: 10 },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        // 4행 (인덱스 3): 소분류 - 회색 (서식.xlsx 원본 indexed=22 = #C0C0C0)
        const row4Style = {
            fill: { fgColor: { rgb: 'C0C0C0' } },
            font: { bold: true, sz: 9 },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        // 데이터 행 스타일 (5행~): 가운데 정렬 + 테두리
        const dataStyle = {
            // 실물은 전 데이터 셀이 텍스트 서식이다(numFmtId 49). 없으면 사용자가 내보낸 뒤
            // 날짜 칸을 고칠 때 Excel이 일련번호로 바꿔 업로드가 깨진다.
            numFmt: '@',
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        const rowCount = wsData.length;
        // 데이터 영역은 A~AX(0~49)만, 코드 범례(BG~BL=58~63)는 3행에만 표시
        const DATA_COL_END = 50;

        for (let c = 0; c < colCount; c++) {
            const col = XLSX.utils.encode_col(c);

            // 3행 (엑셀 행3 = 인덱스 2) — 헤더 스타일은 데이터 영역(0~49)에만 적용
            const cell3Addr = col + '3';
            if (c < DATA_COL_END) {
                if (!ws[cell3Addr]) ws[cell3Addr] = { v: '', t: 's' };
                ws[cell3Addr].s = row3Style;
            } else if (ws[cell3Addr] && ws[cell3Addr].v !== '' && ws[cell3Addr].v !== undefined) {
                // 코드 범례 영역(BG3~BL3): 배경/굵기/테두리 없이 일반 셀 (서식.xlsx 원본 기준)
                ws[cell3Addr].s = {
                    font: { sz: 11, name: '맑은 고딕' },
                    alignment: { horizontal: 'center', vertical: 'center' }
                };
            }

            // 4행 (엑셀 행4 = 인덱스 3) — 데이터 영역만
            if (c < DATA_COL_END) {
                const cell4Addr = col + '4';
                if (!ws[cell4Addr]) ws[cell4Addr] = { v: '', t: 's' };
                ws[cell4Addr].s = row4Style;
            }

            // 5행~ 데이터 행: 데이터 영역(0~49)만 스타일 적용
            if (c < DATA_COL_END) {
                for (let r = 4; r < rowCount; r++) {
                    const addr = col + (r + 1);
                    if (!ws[addr]) ws[addr] = { v: '', t: 's' };
                    ws[addr].s = dataStyle;
                }
            }
        }
    }

    /**
     * 엑셀 3-4행 헤더 셀 병합 적용
     * 3행-4행 세로 병합: 단독 컬럼 (채취년도, 분석의뢰일 등)
     * 3행 가로 병합: 하위 분류가 있는 그룹 (경지구분, 대상지 주소 등)
     */
    applyHeaderMerges(ws) {
        // 흙토람 2026-12-17 실물 서식의 병합 35개 (tests/fixtures/heuktoram-soil-form.xlsx)
        const v = (c) => ({ s: { r: 2, c }, e: { r: 3, c } });          // 3행-4행 세로 병합
        const h = (c1, c2) => ({ s: { r: 2, c: c1 }, e: { r: 2, c: c2 } }); // 3행 가로 병합
        const merges = [
            // 1·2행은 데이터 끝(AX)이 아니라 AT(45)까지다 — 실물 그대로
            { s: { r: 0, c: 0 }, e: { r: 0, c: 45 } },  // A1:AT1
            { s: { r: 1, c: 0 }, e: { r: 1, c: 45 } },  // A2:AT2
            // A·B·C·H·M·P·Q·R·S·T, AF~AT, AU
            ...[0, 1, 2, 7, 12, 15, 16, 17, 18, 19].map(v),
            ...Array.from({ length: 15 }, (_, i) => v(31 + i)),
            v(46),
            h(3, 4),    // D3:E3 경지구분
            h(5, 6),    // F3:G3 용도구분
            h(8, 11),   // I3:L3 대상지 주소
            h(13, 14),  // N3:O3 지번
            h(20, 27),  // U3:AB3 경작자 주소
            h(28, 29),  // AC3:AD3 개인 (농업e지 조회용)
            h(47, 49),  // AV3:AX3 개인정보 수집 이용 제공 동의
        ];

        ws['!merges'] = (ws['!merges'] || []).concat(merges);
    }

    // ========================================
    // 공익직불제 이행점검 일괄입력 양식 내보내기 (SAMPL-1-87)
    // ========================================

    async exportToGongik() {
        let targetRows = this.flatRows;
        if (this.selectedKeys.size > 0) {
            targetRows = this.flatRows.filter(r => this.selectedKeys.has(r.key));
        }

        if (targetRows.length === 0) {
            if (window.showToast) window.showToast('내보낼 데이터가 없습니다.', 'warning');
            return;
        }

        if (targetRows.length > 300) {
            if (!confirm(`${targetRows.length}건을 내보냅니다. 공익직불제 일괄등록은 1회 300건 이하를 권장합니다. 계속하시겠습니까?`)) {
                return;
            }
        }

        try {
            const wb = XLSX.utils.book_new();
            const wsData = this.buildGongikWorksheetData(targetRows);
            const ws = XLSX.utils.aoa_to_sheet(sanitizeExcelAoa(wsData));

            ws['!cols'] = this.getGongikColumnWidths();
            this.applyGongikHeaderStyles(ws, wsData);
            this.applyGongikHeaderMerges(ws);

            // 1행(안내문) 높이 — wrapText 멀티라인
            ws['!rows'] = ws['!rows'] || [];
            ws['!rows'][0] = { hpt: 150 };

            XLSX.utils.book_append_sheet(wb, ws, '일괄등록양식');

            const arrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
            const validations = this.buildGongikDataValidations(targetRows.length);
            const patchedBuffer = await this.finalizeXlsxPackage(
                await this.injectDataValidations(arrayBuffer, validations));

            const fileName = `공익직불제_이행점검_${this.selectedYear}_${new Date().toISOString().slice(0, 10)}.xlsx`;
            this.downloadBuffer(patchedBuffer, fileName);

            if (window.showToast) {
                window.showToast(`${targetRows.length}건 공익직불제 양식으로 내보냈습니다.`, 'success');
            }
        } catch (e) {
            (window.logger?.error || console.error)('공익직불제 내보내기 실패:', e);
            if (window.showToast) window.showToast('내보내기에 실패했습니다.', 'error');
        }
    }

    /**
     * 공익직불제 용도구분 코드 → 라벨 (흙토람 용도구분 라벨과 동일 기준)
     */
    getGongikUsageLabel(usageCode) {
        const usageLabels = {
            '0': '일반적인토양검정',
            '1': '토양개량제 규산',
            '2': '토양개량제 석회질',
            '3': '녹비작물'
        };
        return usageLabels[usageCode] || '일반적인토양검정';
    }

    /**
     * 공익직불제 시행전후 표기 (영문 BEFORE/AFTER).
     * 용도구분 0(일반)이면 AFTER. 시행전후 미선택(해당없음)도 빈값.
     */
    getGongikBeforeAfter(usageCode) {
        // 공익직불제 양식 규칙: 용도구분=일반적인토양검정(0)이면 시행 후(AFTER)로 입력
        if (usageCode === '0' || usageCode === '') return 'AFTER';
        const v = this.bulkBeforeAfterSelect?.value || '';
        if (v === 'Y') return 'AFTER';
        if (v === 'N') return 'BEFORE';
        return '';
    }

    /**
     * 공익직불제 경지구분 1차 매핑.
     * row.log.landClass1 === '공익직불제' → '직불(일반)', 그 외 값은 원문 출력.
     */
    getGongikLandClass1(landClass1) {
        const v = (landClass1 && String(landClass1).trim()) || '';
        if (v === '공익직불제') return '직불(일반)';
        return v;
    }

    /**
     * 공익직불제 AOA(행 배열) 빌드.
     * 40개 데이터 컬럼을 C열(인덱스 2)부터 배치. A·B(0,1)는 비움.
     * 컬럼 절대 인덱스: C=2, D=3, ... AN=39.
     */
    buildGongikWorksheetData(rows) {
        const collector = this.collectorInput?.value || '';

        // 헤더 3행(안내문·대분류·소분류)은 C 기준 상대 컬럼맵 상수에서 생성
        const data = [
            makeGongikRow({ 0: GONGIK_WS_GUIDE }),
            makeGongikRow(GONGIK_WS_HEADER2),
            makeGongikRow(GONGIK_WS_HEADER3),
        ];

        // 4행~: 데이터
        for (const row of rows) {
            data.push(this._buildGongikDataRow(row, collector));
        }
        return data;
    }

    /**
     * 공익직불제 양식 데이터 행 1건 생성 (C 기준 상대 인덱스 → 절대 인덱스 C+offset).
     * 메인 레코드는 gongik 입력 폼이 없어 경영체등록번호/차수/기준년도는 비어 있을 수 있음.
     * @param {Object} row - { key, isSubLot, parcel, subLot, log, crop, baseReceptionNumber }
     * @param {string} collector
     * @returns {Array} 데이터 행
     */
    _buildGongikDataRow(row, collector) {
        const C = GONGIK_WS_C;
        const result = this.testResults[row.key] || {};

        const lotAddr = row.isSubLot && row.subLot
            ? (row.subLot.lotAddress || row.parcel?.lotAddress || '')
            : (row.parcel?.lotAddress || '');

        let isMountain = false;
        if (row.isSubLot && row.subLot) {
            isMountain = row.subLot.isMountain || false;
        } else if (row.parcel) {
            isMountain = row.parcel.isMountain || false;
        }

        const lotParsed = this.parseLotAddress(lotAddr);
        if (isMountain) lotParsed.isMountain = true;

        const category = row.parcel?.category || row.log.subCategory || '';
        const purpose = row.parcel?.purpose || row.log.purpose || '';
        const usageCode = this.getUsageCode(purpose, result.usageCode, this.bulkUsageCodeSelect?.value);

        // 면적: 평이면 ㎡로 변환 (흙토람 export 로직과 동일)
        let areaM2 = row.crop?.area || '';
        if (areaM2 && row.crop?.unit === 'pyeong') {
            const parsed = parseFloat(areaM2);
            if (!isNaN(parsed)) areaM2 = Math.round(parsed * PYEONG_TO_SQM);
        }

        const dataRow = new Array(GONGIK_WS_TOTAL_COLS + C).fill('');
        dataRow[C + 0] = row.log.gongikOrder || '1';                               // C 차수(1차/2차) — 행별 값
        dataRow[C + 1] = row.log.date || '';                                       // D 시료채취일자
        dataRow[C + 2] = result.testDate || '';                                    // E 토양검정일
        dataRow[C + 3] = row.log.date || '';                                       // F 분석의뢰일(접수일자)
        dataRow[C + 4] = this.getGongikUsageLabel(usageCode);                      // G 용도구분-구분
        dataRow[C + 5] = this.getGongikBeforeAfter(usageCode);                     // H 시행전후
        dataRow[C + 6] = collector || row.log.name || '';                          // I 채취자명
        dataRow[C + 7] = row.baseReceptionNumber || String(row.log.receptionNumber || '').replace(/-\d+$/, '') || ''; // J 시료번호
        dataRow[C + 8] = row.log.businessRegNo || '';                              // K 경영체등록번호
        dataRow[C + 9] = row.log.name || '';                                       // L 경작자명
        dataRow[C + 10] = lotParsed.sido;                                          // M 시도
        dataRow[C + 11] = lotParsed.sigungu;                                       // N 시군구
        dataRow[C + 12] = lotParsed.eupmyeondong;                                  // O 읍면동
        dataRow[C + 13] = lotParsed.ri;                                            // P 리
        dataRow[C + 14] = lotParsed.isMountain ? '산' : '일반';                    // Q 일반·산
        dataRow[C + 15] = lotParsed.jibun1;                                        // R 지번1
        dataRow[C + 16] = lotParsed.jibun2;                                        // S 지번2
        dataRow[C + 17] = row.parcel?.note || '';                                  // T 상세주소
        dataRow[C + 18] = this.getGongikLandClass1(row.log.landClass1);            // U 경지구분 1차
        dataRow[C + 19] = this.getCategoryCode(category);                          // V 경지구분 2차
        dataRow[C + 20] = row.log.addressRoad || row.log.address || '';            // W 경작자 주소
        dataRow[C + 21] = (row.log.phoneNumber || '').replace(/-/g, '');           // 신청자 전화번호
        dataRow[C + 22] = areaM2;                                                  // 대상지면적
        dataRow[C + 23] = row.crop?.name || row.crop?.code || '';                  // 작물명 또는 작물코드
        dataRow[C + 24] = row.log.gongikBaseYear || '';                            // 기준년도 — 행별 값
        dataRow[C + 25] = result.clay || '';                                       // 점토함량
        dataRow[C + 26] = result.pH || '';                                         // pH
        dataRow[C + 27] = result.organicMatter || '';                             // 유기물
        dataRow[C + 28] = result.availableP || '';                                // 유효인산
        dataRow[C + 29] = result.exK || '';                                       // 교환성칼륨
        dataRow[C + 30] = result.exCa || '';                                      // 교환성칼슘
        dataRow[C + 31] = result.exMg || '';                                      // 교환성마그네슘
        dataRow[C + 32] = result.silica || '';                                    // 유효규산
        dataRow[C + 33] = result.ec || '';                                        // 전기전도도
        dataRow[C + 34] = result.limeReq || '';                                   // 석회소요량
        dataRow[C + 35] = result.NO3N || '';                                      // 질산태질소
        dataRow[C + 36] = result.cec || '';                                       // 양이온치환용량
        dataRow[C + 37] = result.NH4N || '';                                      // 암모니아태질소
        return dataRow;
    }

    getGongikColumnWidths() {
        // A,B(빈열) 숨김 + 40개 데이터열
        const widths = [{ hidden: true }, { hidden: true }];
        const dataWidths = [
            6, 14, 14, 18, 18, 10, 10, 10, 16, 10,   // C~L
            12, 10, 10, 8, 8, 8, 8, 16, 12, 10,      // M~V
            24, 16, 12, 18, 14, 10, 6, 8, 10, 12,    // W~AF
            12, 12, 10, 12, 12, 12, 12, 12           // AG~AN
        ];
        for (const w of dataWidths) widths.push({ wch: w });
        return widths;
    }

    /**
     * 공익직불제 헤더 스타일.
     * 2행(대분류)·3행(소분류) 회색 배경 + 테두리, 4행~ 데이터 테두리.
     * 데이터 영역은 C(2) ~ AN(39).
     */
    applyGongikHeaderStyles(ws, wsData) {
        const DATA_START = 2;   // C
        const DATA_END = 40;    // exclusive (C..AN = 인덱스 2..39 → end 40)
        const rowCount = wsData.length;

        const headerBase = {
            fill: { fgColor: { rgb: 'C0C0C0' } },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };
        const row2Style = { ...headerBase, font: { bold: true, sz: 10 } };
        const row3Style = { ...headerBase, font: { bold: true, sz: 9 } };
        const dataStyle = {
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        for (let c = DATA_START; c < DATA_END; c++) {
            const col = XLSX.utils.encode_col(c);

            // 2행(엑셀 행2 = 인덱스 1)
            const cell2 = col + '2';
            if (!ws[cell2]) ws[cell2] = { v: '', t: 's' };
            ws[cell2].s = row2Style;

            // 3행(엑셀 행3 = 인덱스 2)
            const cell3 = col + '3';
            if (!ws[cell3]) ws[cell3] = { v: '', t: 's' };
            ws[cell3].s = row3Style;

            // 4행~ 데이터 (인덱스 3부터)
            for (let r = 3; r < rowCount; r++) {
                const addr = col + (r + 1);
                if (!ws[addr]) ws[addr] = { v: '', t: 's' };
                ws[addr].s = dataStyle;
            }
        }

        // 1행 안내문 셀 스타일
        const cellC1 = ws['C1'];
        if (cellC1) {
            cellC1.s = {
                alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
                font: { sz: 11, name: '맑은 고딕' }
            };
        }
    }

    /**
     * 공익직불제 헤더 병합 (2단 구조).
     * 절대 인덱스 기준: C=2 ... AN=39.
     */
    applyGongikHeaderMerges(ws) {
        const C = 2;
        const merges = [
            // 1행: 안내문 C1 ~ AN1 병합
            { s: { r: 0, c: C }, e: { r: 0, c: C + 37 } },

            // 2행-3행 세로 병합 (단독 컬럼)
            { s: { r: 1, c: C + 0 }, e: { r: 2, c: C + 0 } },   // 차수
            { s: { r: 1, c: C + 1 }, e: { r: 2, c: C + 1 } },   // 시료채취일자
            { s: { r: 1, c: C + 2 }, e: { r: 2, c: C + 2 } },   // 토양검정일
            { s: { r: 1, c: C + 3 }, e: { r: 2, c: C + 3 } },   // 분석의뢰일
            { s: { r: 1, c: C + 6 }, e: { r: 2, c: C + 6 } },   // 채취자명
            { s: { r: 1, c: C + 7 }, e: { r: 2, c: C + 7 } },   // 시료번호
            { s: { r: 1, c: C + 8 }, e: { r: 2, c: C + 8 } },   // 경영체등록번호
            { s: { r: 1, c: C + 9 }, e: { r: 2, c: C + 9 } },   // 경작자명
            { s: { r: 1, c: C + 17 }, e: { r: 2, c: C + 17 } }, // 상세주소
            { s: { r: 1, c: C + 20 }, e: { r: 2, c: C + 20 } }, // 경작자 주소
            { s: { r: 1, c: C + 21 }, e: { r: 2, c: C + 21 } }, // 신청자 전화번호
            { s: { r: 1, c: C + 22 }, e: { r: 2, c: C + 22 } }, // 대상지면적
            { s: { r: 1, c: C + 23 }, e: { r: 2, c: C + 23 } }, // 작물명/코드
            { s: { r: 1, c: C + 24 }, e: { r: 2, c: C + 24 } }, // 기준년도

            // 2행 가로 병합 (그룹 헤더)
            { s: { r: 1, c: C + 4 }, e: { r: 1, c: C + 5 } },    // 용도구분 (구분/시행전후)
            { s: { r: 1, c: C + 10 }, e: { r: 1, c: C + 16 } },  // 대상지 (시도~지번2)
            { s: { r: 1, c: C + 18 }, e: { r: 1, c: C + 19 } },  // 경지구분 (1차/2차)
            { s: { r: 1, c: C + 25 }, e: { r: 1, c: C + 37 } },  // 화학성분값
        ];
        ws['!merges'] = (ws['!merges'] || []).concat(merges);
    }

    /**
     * 공익직불제 데이터 유효성(드롭다운) 규칙.
     * 절대열 기준: G=용도구분 구분(C+4), H=시행전후(C+5), Q=일반·산(C+14).
     */
    buildGongikDataValidations(dataRowCount) {
        if (dataRowCount <= 0) return [];
        const startRow = 4;
        const endRow = 3 + dataRowCount;
        const colG = XLSX.utils.encode_col(2 + 4);   // 용도구분 구분
        const colH = XLSX.utils.encode_col(2 + 5);   // 시행전후
        const colQ = XLSX.utils.encode_col(2 + 14);  // 일반·산
        return [
            {
                sqref: `${colG}${startRow}:${colG}${endRow}`,
                options: ['일반적인토양검정', '토양개량제 규산', '토양개량제 석회질', '녹비작물']
            },
            {
                sqref: `${colH}${startRow}:${colH}${endRow}`,
                options: ['BEFORE', 'AFTER']
            },
            {
                sqref: `${colQ}${startRow}:${colQ}${endRow}`,
                options: ['일반', '산']
            }
        ];
    }

}

// ========================================
// 페이지 초기화
// ========================================

document.addEventListener('DOMContentLoaded', () => {
    // yearSelect 동적 생성 (현재 연도 기준 -2 ~ +5)
    const yearSelect = document.getElementById('yearSelect');
    if (yearSelect) {
        const currentYear = new Date().getFullYear();
        for (let y = currentYear - 2; y <= currentYear + 5; y++) {
            const opt = document.createElement('option');
            opt.value = String(y);
            opt.textContent = String(y);
            yearSelect.appendChild(opt);
        }
    }

    window.heuktoramManager = new HeuktoramManager();
});
