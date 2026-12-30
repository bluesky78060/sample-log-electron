/**
 * 클라우드 접수번호 확인의 시간 상한 (SAMPL-1-167).
 * ⚠️ 4초는 **현장 실측이 아니라 잠정치다.** 느린 회선에서 정상 응답이 실패로
 *    처리될 수 있다. 상한이 없으면 네트워크가 느릴 때 버튼이 영영 반응하지 않아
 *    현장에서는 앱이 죽은 것과 같으므로, 잠정치라도 두는 편을 택했다.
 */
const CLOUD_PRECHECK_TIMEOUT_MS = 4000;

// ========================================
// Base Sample Manager 클래스
// 모든 시료 타입의 공통 기능을 관리하는 기본 클래스
// ========================================

/**
 * 시료 관리의 기본 클래스
 * 모든 시료 타입 (soil, water, compost, pesticide, heavy-metal)이 공통으로 사용하는 기능 제공
 */
class BaseSampleManager {
    /**
     * 편집/저장 대상 레코드를 찾지 못했을 때의 공통 안내 문구 (5타입 통일 — SAMPL-1-147)
     * 지배적 원인이 "다른 연도 데이터"이므로 복구 경로를 함께 알린다.
     */
    static EDIT_TARGET_MISSING_MESSAGE = '수정할 데이터를 찾을 수 없습니다. 다른 연도의 데이터일 수 있습니다.';

    static FARMER_LINK_FAILED_NOTICE = '농가 ID를 연결하지 못했습니다 — 접수는 저장됩니다. 농가 목록 점검이 필요합니다.';

    /** 모달 대기 뒤 재검증 실패 안내 (SAMPL-1-193 §1.6) */
    static SNAPSHOT_ABORT_MESSAGES = {
        'year-changed': '기다리는 동안 연도가 바뀌었습니다. 다시 저장해 주세요.',
        'target-changed': '다른 곳에서 이 접수가 바뀌었습니다. 다시 저장해 주세요.',
        'stale-window': '다른 창에서 이 접수를 먼저 저장했습니다. 이 창의 목록은 그 전 것이라 저장하지 않았습니다. 창을 다시 연 뒤 수정해 주세요.',
        'changed-since-open': '수정 화면을 연 뒤 이 접수가 바뀌었습니다(다른 창의 저장 등). 덮어쓰지 않도록 저장하지 않았습니다. 목록에서 다시 열어 고쳐 주세요.'
    };

    static YEAR_LOADING_MESSAGE = '연도 목록을 아직 다 불러오지 못해 저장하지 않았습니다. 목록이 열린 뒤 다시 해 주세요.';

    /** rowRef 가 ID 없는 접수에 주는 값의 머리 */
    static UNNAMED_REF = 'unnamed/';
    static DELETE_TARGET_MISSING_MESSAGE = '지울 접수를 찾지 못했습니다. 목록을 다시 불러온 뒤 해 주세요.';
    static PICK_TARGET_MISSING_MESSAGE = '고른 접수를 찾지 못했습니다. 목록에서 다시 골라 주세요.';

    /**
     * 분석결과 입력/저장 경로 전용 문구 (SAMPL-1-148)
     * "입력할"은 모달 열기(조회)와 저장 양쪽에서 성립한다.
     */
    static ANALYSIS_TARGET_MISSING_MESSAGE = '분석결과를 입력할 접수 데이터를 찾을 수 없습니다. 다른 연도의 데이터일 수 있습니다.';

    /**
     * @param {Object} config - 시료 타입별 설정
     * @param {string} config.moduleKey - 모듈 키 (예: 'soil', 'water')
     * @param {string} config.moduleName - 모듈 표시명 (예: '토양', '수질분석')
     * @param {string} config.storageKey - localStorage 키 (예: 'soilSampleLogs')
     * @param {boolean} config.debug - 디버그 모드 여부
     */
    constructor(config) {
        // 설정
        this.moduleKey = config.moduleKey;
        this.moduleName = config.moduleName;
        this.storageKey = config.storageKey;
        this.sampleType = config.sampleType || config.moduleName;
        this.autoSaveFile = config.autoSaveFile || `${config.moduleKey}-autosave.json`;
        this.debug = config.debug || false;

        // 상태
        this.sampleLogs = [];
        this.selectedYear = new Date().getFullYear().toString();
        this.editingId = null;
        // 그룹 묶음 수정용 멤버 ID 목록 (단건 편집 시 빈 배열) — water/pesticide/soil 공통
        this.editingGroupIds = [];
        // 검색 필터 상태 (서브클래스가 자체 기본값으로 덮어쓸 수 있음)
        this.currentSearchFilter = {
            dateFrom: '', dateTo: '', name: '',
            receptionFrom: '', receptionTo: '', completed: ''
        };
        this.currentPage = 1;
        this.itemsPerPage = 100;
        this.totalPages = 1;
        this.isCloudSyncing = false;
        this._cloudSyncFailed = false;       // L2: 클라우드 동기화 실패 상태 (중복 토스트 방지)
        this._retryCloudSyncHandler = null;  // L2: online 복귀 재시도 리스너 참조
        this.cloudSyncPromise = null;  // Promise-based lock
        this.listViewStale = true;  // PER-5: 목록 뷰 리렌더 필요 여부
        this._firebaseCache = new Map();  // PER-9: 연도별 Firebase 데이터 캐시 { data, timestamp }
        this._firebaseCacheTTL = 30000;   // PER-9: 캐시 유효 시간 (30초)
        this._firebaseCacheMax = 5;       // 메모리 누수 방지: 캐시 보관 연도 상한
        this._hashChangeHandler = null;   // destroy()에서 해제하기 위한 핸들러 참조

        // PaginationManager 인스턴스
        this.pagination = null;

        // DOM 참조 (서브클래스에서 설정)
        this.form = null;
        this.tableBody = null;
        this.emptyState = null;
        this.recordCountEl = null;

        // 자동 저장 관련
        this.autoSaveTimer = null;
        this.lastSavedDataHash = null;

        // FileAPI 인스턴스
        if (window.createFileAPI) {
            this.FileAPI = window.createFileAPI(this.moduleKey);
        }

        // 다른 창(설정·첫 화면의 캐시 정리)이 이 연도 대장을 지웠거나, 뒤로 가기 캐시에서 돌아왔다 —
        // 그 뒤의 저장소는 이 창이 알던 대장과 이어지지 않는다(markBucketUnrelated)
        this._bucketStorageHandler = (e) => {
            if (e.storageArea && e.storageArea !== window.localStorage) return;
            const b = this._bucketBase;
            if (b && (e.key === null || (e.newValue === null && e.key === this.getStorageKey(b.year)))) this.markBucketUnrelated();
        };
        this._bucketPageShowHandler = (e) => { if (e.persisted) this.markBucketUnrelated(); };
        window.addEventListener?.('storage', this._bucketStorageHandler);
        window.addEventListener?.('pageshow', this._bucketPageShowHandler);
    }

    // ========================================
    // 초기화
    // ========================================

    /**
     * 매니저 초기화
     */
    async init() {
        try {
            this.log('초기화 시작');

            // FileAPI 초기화
            if (this.FileAPI) {
                await this.FileAPI.init(this.getCurrentYear());
            }

            // Firebase + AutoSave 병렬 초기화
            await Promise.all([
                this.initFirebase(),
                this.initAutoSave()
            ]);

            // UI 초기화 (DOM 요소 캐싱)
            this.initUI();

            // 항상 올해로 연다 — 데이터가 있는 해를 고르면 새해 접수가 작년 대장에 들어간다 (SAMPL-1-225)
            this.selectedYear = String(this.getCurrentYear());
            this.syncYearSelects(this.selectedYear);
            this.log('선택된 연도:', this.selectedYear);

            // 선택된 연도의 데이터 로드
            await this.loadYearData(this.selectedYear);

            // 이벤트 리스너 설정
            this.setupEventListeners();

            // 타입별 추가 이벤트 (서브클래스 hook)
            this.setupTypeSpecificEvents();

            // hash 기반 뷰 전환
            this.handleHashChange();
            this._hashChangeHandler = () => this.handleHashChange();
            window.addEventListener('hashchange', this._hashChangeHandler);

            this.log('초기화 완료');
        } catch (error) {
            (window.logger?.error || console.error)('매니저 초기화 실패:', error);
        }
    }

    /**
     * Firebase 초기화
     */
    async initFirebase() {
        if (window.firebaseConfig?.initialize && !window.firebaseInitialized) {
            try {
                window.firebaseInitialized = await window.firebaseConfig.initialize();
                this.log('Firebase 초기화 결과:', window.firebaseInitialized);
            } catch (err) {
                (window.logger?.error || console.error)('Firebase 초기화 에러:', err);
            }
        }

        if (window.firebaseInitialized && window.firestoreDb?.init && !window.firestoreInitialized) {
            try {
                window.firestoreInitialized = await window.firestoreDb.init();
                this.log('Firestore 초기화 결과:', window.firestoreInitialized);
            } catch (err) {
                (window.logger?.error || console.error)('Firestore 초기화 에러:', err);
            }
        }
    }

    // ========================================
    // 연도 관리
    // ========================================

    /**
     * 이 기기 달력의 오늘 yyyy-mm-dd. toISOString·valueAsDate 는 UTC 라 KST 0~9시에 하루 전이 된다 (SAMPL-1-225)
     * @param {Date} [now]
     */
    static today(now = new Date()) {
        const p = (n) => String(n).padStart(2, '0');
        return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
    }

    /**
     * 현재 연도 반환
     */
    getCurrentYear() {
        return new Date().getFullYear();
    }

    /**
     * 연도 없는 옛 저장 키({storageKey})의 자료를 선택 연도 저장소로 한 번만 옮긴다 (Base 공용 — 수질은 부르지 않는다). 옛 키는 지우지 않는다.
     * 옮겼는지는 표식({storageKey}_migrated)으로 기억한다 — 접수 내용으로 추정하면 수정·삭제 뒤 옛 원본이 새해 대장에 되살아난다.
     * 표식 없는 기존 설치는 내용 있는 연도 대장이 있으면 이미 옮긴 것이다(연도별 키를 들인 v1.3.0 부터 첫 실행에 이전이 돌았다).
     * 선택 연도 키가 이미 있으면(비었거나 손상) 덮어쓰지 않고 표식도 안 남긴다. 복사가 실패하면 던지고 표식은 없다.
     * 표식은 옛 키와 접두사가 같아 캐시 정리(cache-manager)가 둘을 함께 지운다 — 표식 이름을 바꾸면 이 짝이 깨진다
     */
    migrateYearlessData() {
        const markKey = `${this.storageKey}_migrated`;
        if (localStorage.getItem(markKey)) return;
        const oldData = this.safeParseArray(this.storageKey);
        if (oldData.length === 0) return;
        if (!this.hasYearData()) {
            const yearKey = this.getStorageKey(this.selectedYear);
            if (localStorage.getItem(yearKey) !== null) return;
            localStorage.setItem(yearKey, JSON.stringify(oldData));
            this.log('기존 데이터를 년도별 저장소로 마이그레이션:', oldData.length, '건');
        }
        // 표식을 못 써도 초기화를 멈추지 않는다 — 다음 실행에 「내용 있는 대장」 갈래에서 표식만 남는다
        try { localStorage.setItem(markKey, '1'); } catch (e) { this.log('옛 키 이전 표식 저장 실패:', e?.message); }
    }

    /** 내용이 있는 연도 대장({storageKey}_YYYY)이 하나라도 있는가 */
    hasYearData() {
        const prefix = `${this.storageKey}_`;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix) && /^\d{4}$/.test(k.slice(prefix.length)) && this.safeParseArray(k).length > 0) return true;
        }
        return false;
    }

    /**
     * 연도별 스토리지 키 생성
     * @param {string} year - 연도
     */
    getStorageKey(year) {
        return `${this.storageKey}_${year}`;
    }

    /**
     * 연도 선택 드롭다운 동기화
     * @param {string} newYear - 새로운 연도
     */
    syncYearSelects(newYear) {
        const yearSelect = document.getElementById('yearSelect');
        const listYearSelect = document.getElementById('listYearSelect');

        if (yearSelect) yearSelect.value = newYear;
        if (listYearSelect) listYearSelect.value = newYear;

        this.selectedYear = newYear;
        this.onYearChange(newYear);
    }

    // ========================================
    // 데이터 관리
    // ========================================

    /**
     * localStorage에서 JSON 배열을 안전하게 읽기 (M5: 3벌 중복 제거)
     * @param {string} key - localStorage 키
     * @returns {Array}
     */
    safeParseArray(key) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    /**
     * 데이터 저장. 저장하지 못했으면 메모리 목록을 마지막으로 저장된 상태로 되돌리고 false 를 돌려준다 —
     * 호출자는 false 면 성공 안내·입력칸 비우기·클라우드 반영을 하지 않는다 (SAMPL-1-217).
     * @returns {boolean}
     */
    saveLogs() {
        let ok = false;
        try {
            ok = this.saveLogsLocal() === true;
        } catch (e) {
            (window.logger?.error || console.error)('로컬 저장 실패:', e);
            this._saveFailure = 'error';
        }
        if (!ok) {
            this.restoreLastSavedLogs();
            this.notifySaveFailure();
            return false;
        }
        this.afterLocalSave();
        this.notifyBucketMerge();
        return true;
    }

    /**
     * 분석결과 한 건과 접수를 함께 저장한다 (SAMPL-1-221). 결과를 로컬에 먼저 쓰고, 이어서 접수를 못 쓰면
     * 그 결과 한 건을 되돌린다 — 결과만 바뀌고 접수 판정은 옛 값인 채로 남기지 않는다.
     * true 일 때만 호출자가 결과를 클라우드에 올리고 창을 닫고 성공을 알린다. 실패 안내는 여기(와 saveLogs)가 띄운다.
     * @param {string} storageKey @param {Record<string, any>} results 이 결과를 넣은 연도 맵
     * @param {string} resultKey @param {Record<string, any>|undefined} prev 넣기 전 그 결과(없었으면 undefined)
     * @param {(() => void)|null} touchLog 접수에 판정 등을 옮긴다. null 이면 접수는 저장하지 않는다
     * @returns {boolean}
     */
    commitResultWithLog(storageKey, results, resultKey, prev, touchLog) {
        if (!window.ResultStore.write(storageKey, results)) return false;
        if (!touchLog) return true;
        const written = JSON.stringify(results[resultKey]);
        touchLog();
        if (this.saveLogs()) return true; // 못 쓰면 saveLogs 가 접수 목록을 되돌리고 알렸다
        window.ResultStore.revertOne(storageKey, resultKey, prev, written);
        return false;
    }

    /**
     * 연도 버킷 로컬 저장만 — 동기 영수증(SAMPL-1-193 §1.7). 용량 초과·다른 창과의 충돌이면 false
     * (까닭은 this._saveFailure), 그 밖의 예외는 던진다. 토스트를 띄우지 않는다(안내는 호출자가 한 번 고른다).
     * @returns {boolean}
     */
    saveLogsLocal() {
        this.listViewStale = true;  // PER-5: 데이터 변경 시 목록 리렌더 필요
        this._firebaseCache.delete(this.selectedYear);  // PER-9: 캐시 무효화
        // 저장 전 hook (서브클래스에서 데이터 가공)
        const processed = this.onBeforeSave(this.sampleLogs);
        if (processed) this.sampleLogs = processed;

        // ID 생성 (없는 경우) — 0 도 ID 다(클라우드 문서 경로 기준 idKey)
        const unnamed = window.YearBucketMerge.hasUnnamed(this.sampleLogs);
        const renamed = [];
        this.sampleLogs = this.sampleLogs.map(item => ({
            ...item,
            id: window.YearBucketMerge.idKey(item.id) ? item.id : this.assignSavedId(item, renamed)
        }));
        const changed = this.markChangedRecords();
        const ok = this.writeYearBucket(unnamed);
        if (ok) this.renameRowRefs(renamed);
        this._changedOnSave = ok ? changed : [];
        return ok;
    }

    /**
     * 이 창이 마지막으로 읽거나 쓴 뒤 내용이 바뀐 기록 — 저장 뒤 클라우드에 올릴 것이다(그해 전체가 아니다, SAMPL-1-229).
     * 바뀌었는데 updatedAt 을 새로 두지 않은 기록(분석결과 판정 옮기기 등)은 지금 시각으로 둔다 — 업로드가 실패해도 다음 병합이 「올릴 것」으로 알아본다.
     * 기준이 없으면(이 연도를 읽은 적 없음) 아직 올리지 않은 기록만 고른다.
     * @returns {Array}
     */
    markChangedRecords() {
        const b = this._bucketBase?.year === String(this.selectedYear) ? this._bucketBase : null;
        const pending = window.SyncUtils?.isPendingUpload || (() => true);
        const ts = window.SyncUtils?.getTimestamp || (() => NaN);
        return this.sampleLogs.filter(l => {
            if (!l || typeof l !== 'object') return false;
            if (!b) return pending(l);
            const prev = b.memPrints.get(window.YearBucketMerge.idKey(l.id));
            if (prev !== undefined && window.YearBucketMerge.same(l, JSON.stringify(l), prev)) return false;
            let prevAt;
            try { prevAt = prev === undefined ? undefined : JSON.parse(prev).updatedAt; } catch { prevAt = undefined; }
            // 이 창에 새로 들어온 기록(가져오기·복원)의 옛 업로드 표시는 뗀다 — 두면 업로드가 실패한 뒤 다시 읽을 때 「다른 PC 가 지웠다」로 읽혀 사라진다
            if (prev === undefined) delete l.syncedAt;
            // 앞 판과 updatedAt 이 같으면 새로 둔다 — 앞 판의 업로드 성공 표시(markUploaded)가 이 판에 붙지 않게.
            // 시계는 앞으로 밀지 않는다(미래 시각은 다른 PC 의 나중 수정을 이긴다) — 같은 밀리초만 피한다
            if (!pending(l) || (prev !== undefined && ts(prevAt) === ts(l.updatedAt))) {
                l.updatedAt = this.freshStamp(l, prevAt);
            }
            return true;
        });
    }

    /**
     * 기록 l 에 줄 새 updatedAt(지금, ISO). l 의 syncedAt·앞 판 시각·이 창이 이미 준 시각과 같은 밀리초는 피한다 —
     * 응답 전인 앞선 판의 성공 표시(markUploaded)가 나중 판에 붙지 않게. 시계를 앞으로 밀지는 않는다(밀리초만 더한다)
     */
    freshStamp(l, prevAt) {
        const ts = window.SyncUtils?.getTimestamp || (() => NaN);
        const used = this._usedStamps || (this._usedStamps = new Set());
        const id = window.YearBucketMerge.idKey(l.id);
        let t = Date.now();
        while (t === ts(l.syncedAt) || t === ts(prevAt) || used.has(`${id}|${t}`)) t += 1;
        used.add(`${id}|${t}`);
        return new Date(t).toISOString();
    }

    /**
     * 자동저장 파일에서 복원한다. 파일을 기다리는 사이 다른 창이 이 연도 대장을 채웠으면 복원하지 않고 그 대장을 읽는다 —
     * 같은 접수를 새 무작위 ID 로 한 번 더 넣지 않게. 아니면 곧바로 저장한다(ID 없는 접수는 저장이 ID 를 붙인다).
     * @param {Array} data @param {(logs: Array) => Array} [prepare] 복원 전 이관 @returns {Promise<boolean>} 목록을 바꿨으면 true
     */
    async restoreFromAutoSave(data, prepare = (d) => d) {
        if (this.readStoredBucket()?.length) {
            await this.loadYearData(this.selectedYear);
            return true;
        }
        this.sampleLogs = prepare(data);
        return this.saveLogs(); // 못 쓰면 되돌리고 알린다
    }

    /** 지금 저장소에 있는 이 연도 대장 — 비었거나 못 읽으면 null */
    readStoredBucket(year = this.selectedYear) {
        return window.YearBucketMerge.parseStored(localStorage.getItem(this.getStorageKey(year)));
    }

    /** 다른 창이 먼저 저장한 접수까지 본 이 연도 대장(못 읽으면 빈 배열) — 번호 중복 검사용 */
    readStoredLogs() {
        return (this.readStoredBucket() || []).filter(Boolean);
    }

    /**
     * 이 창의 목록을 연도 대장에 쓴다. 같은 컴퓨터의 다른 창이 그 사이 저장한 접수·수정·삭제는
     * 이 창이 마지막으로 읽거나 쓴 상태(markBucketSynced)와 비교해 살린다(YearBucketMerge.merge).
     * 같은 접수를 양쪽이 바꿨으면 쓰지 않는다 — 덮어쓰지 않고 알리는 쪽이다 (SAMPL-1-217).
     * @param {boolean} [unnamed] 이 목록에 ID 없이 들어온 접수가 있다(읽은 옛 대장·가져온 파일·자동저장 복원) —
     *   저장 직전에 ID 를 붙인 호출자는 붙이기 전의 값을 넘긴다
     * @returns {boolean} 용량 초과·충돌이면 false(this._saveFailure 에 까닭), 그 밖의 예외는 던진다
     */
    writeYearBucket(unnamed = window.YearBucketMerge.hasUnnamed(this.sampleLogs)) {
        this._saveFailure = null;
        this._lastBucketMerge = null;
        const year = String(this.selectedYear);
        const b = this._bucketBase;
        // 메모리는 다른 연도의 목록이다 — 연도를 바꾸고 아직 다 읽지 못했다. 쓰면 그 연도가 섞인다
        if (b && b.year !== year) {
            this._saveFailure = 'year-mismatch';
            return false;
        }
        const explicit = this._explicitIds || null;
        this._explicitIds = null; // 이번 병합 한 번에만 쓴다(다시 읽으면 markBucketSynced 도 지운다)
        let result;
        if (b && (b.unnamed || (unnamed && !b.unrelated))) {
            // ID 없이 들어온 접수는 다른 창의 사본과 ID 로 견줄 수 없다(다른 창은 같은 접수에 다른 ID 를 붙인다).
            // 그 사이 대장이 바뀌었으면 합치지 않고 거부한 뒤 다시 읽는다. 그대로면(지워졌어도) 이 창 목록을 쓴다.
            // b.unnamed: 읽은 대장이 그랬다 — 실패한 저장이 메모리에만 ID 를 남겼어도 본다(토양은 제자리에 붙인다).
            // unrelated 인 창의 가져오기는 합친다 — 다시 읽으면 이 창에만 남은 접수(캐시 정리 뒤)를 잃는다
            const now = localStorage.getItem(this.getStorageKey(year));
            if (now !== null && now !== b.text) {
                this._saveFailure = 'conflict';
                this._lastBucketMerge = { logs: [], adopted: [], updatedByOther: [], removedByOther: [], conflicts: [], unnamed: true };
                return false;
            }
            result = { logs: this.sampleLogs, adopted: [], updatedByOther: [], removedByOther: [], conflicts: [] };
        } else {
            // 저장소의 ID 없는 접수(이 창의 기준 뒤에 다른 곳이 쓴 것)는 ID 를 붙여 들인다 — 이 쓰기로 곧바로 저장된다
            const stored = this.readStoredBucket(year);
            if (stored) window.YearBucketMerge.assignLegacyIds(stored);
            result = window.YearBucketMerge.merge({ mine: this.sampleLogs, stored, base: b, unrelated: !!b?.unrelated, explicit });
        }
        if (result.conflicts.length > 0) {
            this._saveFailure = 'conflict';
            this._lastBucketMerge = result;
            (window.logger?.warn || console.warn)('[연도 대장] 다른 창과 같은 접수를 고쳐 저장하지 않음', result.conflicts.map(c => c.id));
            return false;
        }
        const json = JSON.stringify(result.logs);
        try {
            localStorage.setItem(this.getStorageKey(year), json);
        } catch (e) {
            if (e.name === 'QuotaExceededError' || e.code === 22) {
                (window.logger?.warn || console.warn)('localStorage 용량 초과:', e);
                this._saveFailure = 'quota';
                return false;
            }
            throw e;
        }
        // 들여온 것만 갈아 끼운다 — 이 창의 레코드 객체는 그대로 둔다(토양은 밖에 넘긴 참조를 쓴다)
        if (result.logs !== this.sampleLogs) this.sampleLogs = result.logs;
        this._lastBucketMerge = result;
        this.markBucketSynced({ year, stored: result.logs, json });
        this.log('💾 로컬 저장 완료:', result.logs.length, '건');
        return true;
    }

    /**
     * 이 창이 연도 대장과 같아진 시점을 기록한다 — 다음 저장에서 「누가 바꿨나」를 가르는 기준이다.
     * 저장소를 직접 쓰거나 읽어 메모리를 맞춘 곳은 모두 불러야 한다(안 부르면 그 뒤 다른 창의 변경을 이 창의 변경으로 본다).
     * @param {{ year?: string, stored?: Array, json?: string, text?: string | null }} [opts] year: 메모리 목록의 연도(기본 selectedYear) /
     *   stored: 그때 저장소의 목록(생략하면 다시 읽는다) / json: 메모리 목록의 JSON(되돌리기용, 방금 쓴 문자열) /
     *   text: stored 를 읽은 저장소 문자열(stored 를 먼저 읽어 두었으면 넘긴다)
     */
    markBucketSynced({ year: y, stored, json, text: given } = {}) {
        const year = String(y ?? this.selectedYear);
        const text = given !== undefined ? given : (json ?? localStorage.getItem(this.getStorageKey(year)));
        // 다시 읽은 저장소에서는 메모리에 있는 ID 만 기준에 넣는다 — 다른 창이 막 끼워 넣은 접수를
        // 「이 창이 알던 것」으로 잡으면, 메모리에 없으니 다음 저장에서 「이 창이 지웠다」로 읽혀 빠진다
        const mem = new Set(this.sampleLogs.filter(l => l && l.id != null).map(l => String(l.id)));
        const all = stored || this.readStoredBucket(year) || [];
        const storedLogs = stored || all.filter(l => l && mem.has(String(l.id)));
        const snap = window.YearBucketMerge.snapshot(this.sampleLogs, storedLogs);
        // unnamed·text: 그때 저장소에 ID 없는 접수가 있었는가, 그때의 저장소 문자열 — writeYearBucket 이
        // ID 없는 접수를 쓸 때 「그 사이 대장이 바뀌었나」를 본다
        this._bucketBase = { year, ...snap, json: json ?? JSON.stringify(this.sampleLogs), text, unnamed: window.YearBucketMerge.hasUnnamed(all) };
        this._explicitIds = null;
    }

    /** 저장소가 이 창이 알던 대장과 이어지지 않는다 — 다음 저장은 아무것도 빼지 않고 합친다(되돌리기용 json 은 남긴다) */
    markBucketUnrelated() {
        if (this._bucketBase) this._bucketBase.unrelated = true;
    }

    /** 저장 실패 뒤 — 메모리 목록을 마지막으로 저장소와 같았던 상태로 되돌린다(저장 안 된 변경이 화면에 남지 않게) */
    restoreLastSavedLogs() {
        const base = this._bucketBase;
        if (!base) return; // 연도가 달라도 메모리는 base 의 연도 목록이다 — 그 목록으로 되돌린다
        try {
            this.sampleLogs = JSON.parse(base.json);
        } catch {
            return;
        }
        this.listViewStale = true;
        try {
            this.filterAndRenderLogs();
        } catch (e) {
            (window.logger?.warn || console.warn)('저장 실패 뒤 목록 갱신 실패', e);
        }
    }

    /** 저장 실패 안내 — 까닭별로 한 번. 충돌이면 이 연도를 다시 읽어 다음 시도가 최신 목록에서 하게 한다 */
    notifySaveFailure() {
        const reason = this._saveFailure;
        if (reason === 'conflict') {
            this.showToast(this.bucketConflictMessage(), 'error');
            this.reloadAfterConflict();
            return;
        }
        if (reason === 'year-mismatch') {
            this.showToast(BaseSampleManager.YEAR_LOADING_MESSAGE, 'warning');
            return;
        }
        this.showToast(reason === 'quota'
            ? '저장 공간이 부족해 저장하지 못했습니다. 오래된 연도의 데이터를 정리해 주세요.'
            : '저장하지 못했습니다. 저장소 접근 상태를 확인한 뒤 다시 시도해 주세요.', 'error');
    }

    bucketConflictMessage() {
        if (this._lastBucketMerge?.unnamed) {
            return '다른 창이 이 연도 대장을 먼저 저장했습니다. 옛 접수(ID 없음)를 두 번 넣지 않도록 저장하지 않았습니다. 목록을 다시 불러왔으니 확인한 뒤 다시 해 주세요.';
        }
        const conflicts = this._lastBucketMerge?.conflicts || [];
        const nums = [...new Set(conflicts.map(c => (c.mine || c.stored)?.receptionNumber).filter(Boolean).map(String))];
        const which = nums.length ? ` (접수번호 ${nums.slice(0, 5).join('·')}${nums.length > 5 ? ' 외' : ''})` : '';
        return `다른 창에서 먼저 바꾼 접수${which}를 이 창의 옛 내용으로 덮어쓰지 않도록 저장하지 않았습니다. 목록을 다시 불러왔으니 확인한 뒤 다시 해 주세요.`;
    }

    /** 충돌로 저장을 멈춘 뒤 이 연도를 다시 읽는다. 고치던 입력칸은 그대로 둔다(loadYearData 는 폼을 비우지 않는다) */
    reloadAfterConflict() {
        const year = this.selectedYear;
        Promise.resolve()
            .then(() => this.loadYearData(year))
            .catch(e => (window.logger?.warn || console.warn)('충돌 뒤 다시 읽기 실패', e));
    }

    /** 저장이 다른 창의 접수를 들이거나 뺐으면 알린다 — 저장 성공 뒤 한 번 */
    notifyBucketMerge() {
        const r = this._lastBucketMerge;
        this._lastBucketMerge = null;
        if (!r) return;
        const parts = [];
        if (r.adopted.length) parts.push(`접수 ${r.adopted.length}건`);
        if (r.updatedByOther.length) parts.push(`수정 ${r.updatedByOther.length}건`);
        if (r.removedByOther.length) parts.push(`삭제 ${r.removedByOther.length}건`);
        if (parts.length) this.showToast(`다른 창에서 저장된 ${parts.join('·')}도 함께 반영했습니다.`, 'info');
        if (r.adopted.length) {
            const adopted = new Set(r.adopted);
            const kept = r.logs.filter(l => !adopted.has(l));
            const overlap = window.YearBucketMerge.overlappingNumbers(kept, r.adopted, (l) => this.receptionNumberKey(l));
            if (overlap.length) {
                this.showToast(`다른 창에서 가져온 접수와 접수번호가 겹칩니다: ${overlap.join('·')}번. 목록에서 확인해 번호를 고쳐 주세요.`, 'warning');
            }
        }
    }

    /** 접수번호 겹침 비교 키 — 토양은 경지구분까지 본다(오버라이드) */
    receptionNumberKey(log) {
        return window.YearBucketMerge.numberKey(log);
    }

    /** 로컬 저장이 끝난 뒤의 클라우드·자동저장·화면 후속 (saveLogs 후반부) */
    afterLocalSave() {
        // Firebase 백그라운드 동기화 (UI 비블로킹 — 실패 시 토스트 + online 재시도)
        // 주의: batchSave는 실패 시 throw가 아닌 false 반환 → 반환값 검사 필수
        // 빈 배열은 batchSave가 false를 반환하므로 호출 생략
        const changed = this._changedOnSave || [];
        this._changedOnSave = null;
        if (window.firestoreDb?.isEnabled() && changed.length > 0) this.uploadRecords(changed);

        // 자동 저장 트리거
        this.triggerAutoSave();

        // 레코드 수 업데이트
        this.updateRecordCount();

        // 저장 후 hook
        this.onAfterSave(this.sampleLogs);
    }

    /**
     * 기록을 클라우드에 올린다(백그라운드). 성공하면 올린 판에 syncedAt 을 붙이고, 실패하면 알린 뒤 온라인 복귀 때 다시 읽어 올린다.
     * batchSave 는 실패 시 throw 가 아닌 false 를 돌려준다. 빈 배열은 false 라 부르지 않는다.
     * @param {Array} records @param {string} [year] @returns {Promise<boolean>}
     */
    uploadRecords(records, year = this.selectedYear) {
        const sent = records.map(l => ({ ...l }));
        if (!sent.length) return Promise.resolve(true);
        return window.firestoreDb.batchSave(this.moduleKey, parseInt(year, 10), sent)
            .then(ok => {
                if (!ok) { this._handleCloudSyncFailure(); return false; }
                this.log('Firebase 동기화 완료:', sent.length, '건');
                this.markUploaded(year, sent);
                return true;
            })
            .catch(err => {
                (window.logger?.error || console.error)('Firebase 동기화 실패:', err);
                this._handleCloudSyncFailure();
                return false;
            });
    }

    /**
     * 올린 판에 syncedAt 을 붙인다(메모리와 그 연도 대장) — 다음 병합이 「올린 적 있다」로 보고, 클라우드에 없으면 다른 PC 가 지운 것으로 읽는다.
     * 그 사이 또 고친 기록(updatedAt 이 다르다)은 그대로 둔다 — 아직 올릴 것이다. 대장에는 표시만 더한다(다른 창의 저장분을 들이거나 덮지 않는다).
     * 성공해도 온라인 복귀 재시도는 남긴다 — 다른 기록(다른 연도)의 성공이 실패한 기록의 재시도를 지우지 않게. 다음 실패는 다시 알린다.
     * @param {string} year @param {Array<{ id: any, updatedAt?: any }>} sent
     */
    markUploaded(year, sent) {
        this._cloudSyncFailed = false;
        const y = String(year);
        const at = new Map(sent.map(s => [String(s.id), JSON.stringify(s.updatedAt ?? null)]));
        const now = new Date().toISOString();
        const ts = window.SyncUtils.getTimestamp;
        const later = new Map();
        const stamp = (l) => {
            if (!l || !at.has(String(l.id))) return false;
            if (JSON.stringify(l.updatedAt ?? null) === at.get(String(l.id))) { l.syncedAt = l.updatedAt || now; return true; }
            // 올린 뒤 또 고친 판 — 클라우드의 올린 판은 서버 시각(이 판보다 나중)을 받았다. 응답 시각으로 두어 다시 읽을 때 그 판에 지지 않게
            if (!window.SyncUtils.isPendingUpload(l) || ts(l.updatedAt) >= Date.now()) return false;
            if (!later.has(String(l.id))) later.set(String(l.id), this.freshStamp(l));
            l.updatedAt = later.get(String(l.id));
            return true;
        };
        if (y === String(this.selectedYear)) this.sampleLogs.forEach(stamp);
        try {
            const key = this.getStorageKey(y);
            // 읽은 뒤 다른 창이 썼으면 덮지 않고 다시 읽어 붙인다 — 건너뛰면 다시 열 때 올린 적 없는 기록으로 읽혀 다른 PC 가 지운 것을 되살린다
            for (let i = 0; i < 3; i++) {
                const text = localStorage.getItem(key);
                const list = window.YearBucketMerge.parseStored(text);
                if (!list || !list.filter(stamp).length) return;
                const json = JSON.stringify(list);
                if (localStorage.getItem(key) !== text) continue;
                localStorage.setItem(key, json);
                const b = this._bucketBase;
                if (b && b.year === y && b.text === text) b.text = json; // 표시만 더했다 — 「그 사이 대장이 바뀌었다」로 보지 않게
                return;
            }
        } catch (e) {
            (window.logger?.warn || console.warn)('업로드 표시 저장 실패', e);
        }
    }

    /**
     * 샘플 삭제 - Firebase 우선
     * @param {string} id - 삭제할 샘플 ID
     */
    async deleteSample(id) {
        this.listViewStale = true;  // PER-5
        this._firebaseCache.delete(this.selectedYear);  // PER-9: 캐시 무효화

        // 로컬 삭제 먼저 (UI 블로킹 방지)
        const before = this.sampleLogs.length;
        this.sampleLogs = this.sampleLogs.filter(l => this.rowRef(l) !== String(id));
        if (this.sampleLogs.length === before) {
            this.notifyEditTargetMissing('deleteSample', { requestedId: id }, BaseSampleManager.DELETE_TARGET_MISSING_MESSAGE);
            return;
        }
        if (!this.saveLogs()) return; // 못 지웠다 — 목록은 되돌려졌고 클라우드에서도 지우지 않는다
        this._cancelEditIfDeleted([id]);
        this.filterAndRenderLogs();
        this.showToast('삭제되었습니다.', 'success');

        // Firebase 삭제 (백그라운드 — 실패 시 다음 병합에서 항목이 부활할 수 있으므로 사용자에게 알림)
        if (window.firestoreDb?.isEnabled() && this.cloudIds([id]).length) {
            window.firestoreDb.delete(this.moduleKey, parseInt(this.selectedYear, 10), String(id))
                .then(ok => {
                    if (ok) this.log('Firebase 삭제 완료:', id);
                    else this._handleCloudSyncFailure();
                })
                .catch(err => {
                    (window.logger?.error || console.error)('Firebase 삭제 실패:', err);
                    this._handleCloudSyncFailure();
                });
        }
    }

    /**
     * L2: 클라우드 동기화 실패 처리 — 사용자 알림 + 온라인 복귀 시 1회 자동 재시도
     * batchSave/delete는 실패 시 false를 반환하므로 호출부에서 이 메서드를 호출한다.
     */
    _handleCloudSyncFailure() {
        if (this._cloudSyncFailed) return;  // 이미 알림/재시도 대기 중이면 중복 방지
        this._cloudSyncFailed = true;
        this.showToast(
            '클라우드 동기화 실패 — 데이터는 이 컴퓨터에 저장되어 있습니다. 온라인 연결 시 자동 재시도합니다.',
            'error'
        );
        if (!this._retryCloudSyncHandler) {
            this._retryCloudSyncHandler = () => {
                this._retryCloudSyncHandler = null;
                this._cloudSyncFailed = false;
                this.log('🔁 온라인 복귀 — 클라우드 동기화 재시도');
                this._retryCloudSyncAction();
            };
            window.addEventListener('online', this._retryCloudSyncHandler, { once: true });
        }
    }

    /**
     * L2: online 복귀 시 실행할 재시도 동작 — 이 연도를 다시 읽는다. 병합 뒤 이 PC 의 미업로드 기록만 올린다(loadYearData).
     * 그대로 다시 올리면 그 사이 다른 PC 가 고치거나 지운 기록을 이 PC 의 옛 사본으로 덮는다 (SAMPL-1-229)
     */
    _retryCloudSyncAction() {
        this._firebaseCache.delete(this.selectedYear); // 30초 캐시로 병합하면 올리지 않는다 — 새로 읽는다
        Promise.resolve()
            .then(() => this.loadYearData(this.selectedYear))
            .catch(e => (window.logger?.warn || console.warn)('동기화 재시도 실패', e));
    }

    /**
     * L2: 동기화 성공 시 실패 상태 해제 — 플래그 리셋 + 대기 중 재시도 리스너 정리
     */
    _clearCloudSyncFailure() {
        this._cloudSyncFailed = false;
        if (this._retryCloudSyncHandler) {
            window.removeEventListener('online', this._retryCloudSyncHandler);
            this._retryCloudSyncHandler = null;
        }
    }

    /**
     * 년도별 데이터 로드
     * @param {string} year - 연도
     */
    async loadYearData(year) {
        this.listViewStale = true;  // PER-5
        this.log(`📅 ${year}년 데이터 로드 시작`);
        // 연도를 빠르게 두 번 바꾸면 먼저 시작한 로드의 클라우드 응답이 늦게 와서 나중 연도 화면을 덮는다 (SAMPL-1-206)
        const loadSeq = this._loadYearSeq = (this._loadYearSeq || 0) + 1;
        const superseded = () => loadSeq !== this._loadYearSeq;

        try {
            const yearStorageKey = this.getStorageKey(year);
            this.log(` loadYearData - storageKey:`, yearStorageKey);

            // Firebase가 활성화되어 있으면 Firebase에서 먼저 데이터 로드
            if (window.firebaseConfig?.isEnabled()) {
                try {
                    // PER-9: TTL 기반 Firebase 캐시 확인
                    const cacheEntry = this._firebaseCache.get(year);
                    const cacheValid = cacheEntry && (Date.now() - cacheEntry.timestamp < this._firebaseCacheTTL);
                    this.log(cacheValid ? ` Firebase 캐시 사용 (${year}년)` : ` Firebase에서 데이터 로드 시작`);
                    // SAMPL-1-80: firebaseLogs와 함께 fromCache(읽기 신뢰도)도 확보
                    let firebaseLogs, fromCache, readError = null;
                    if (cacheValid) {
                        firebaseLogs = cacheEntry.data;
                        fromCache = cacheEntry.fromCache === true;  // 캐시된 응답의 원래 신뢰도 보존
                    } else {
                        const res = await this.loadFromFirebase(year);
                        firebaseLogs = res.data;
                        fromCache = res.fromCache === true;
                        readError = res.error || null;
                    }
                    if (superseded()) { this.log(` ${year}년 응답이 늦어 버립니다 (더 나중 로드가 있음)`); return; }

                    if (firebaseLogs && firebaseLogs.length > 0) {
                        this.log(` Firebase 데이터:`, firebaseLogs.length, '건', `(fromCache=${fromCache})`);

                        // L2-P0: 무병합 덮어쓰기 금지 — 미업로드 로컬 항목(syncedAt 없음) 보존
                        // SAMPL-1-80: fromCache(불완전 가능) 읽기에서는 cross-device 삭제를 보류
                        // ID 없는 옛 접수는 병합 전에 ID 를 붙인다 — 병합은 ID 가 없으면 접수번호로 묶어 같은 번호끼리 합치고, 번호도 없으면 버린다
                        const localLogs = window.YearBucketMerge.assignLegacyIds(this.safeParseArray(yearStorageKey));
                        const merged = window.SyncUtils?.mergeCloudData
                            ? window.SyncUtils.mergeCloudData(localLogs, firebaseLogs, { fromCache })
                            : { data: this.smartMerge(localLogs, firebaseLogs, { allowDeletions: !fromCache }), toUpload: [] };
                        this.sampleLogs = merged.data;
                        // ⚠️ **이 경로가 담당자가 실제로 겪는 첫 화면 로드다** (SAMPL-1-166).
                        //    `mergeCloudData`는 충돌을 돌려주는데 `merged.data`만 쓰고 넘어가면
                        //    B안의 알림이 정작 가장 흔한 경로에서 울리지 않는다(독립 리뷰 MAJOR).
                        //    `syncWithCloud`만 알리면 반쪽짜리다.
                        this.notifyReceptionConflicts(merged.receptionConflicts);

                        // PER-9: TTL 포함 캐시 저장 (Firebase 원본 응답 기준 — 병합 결과 아님)
                        if (!cacheValid) {
                            // 메모리 누수 방지: 상한 초과 시 가장 오래된 항목 제거(LRU 근사)
                            if (this._firebaseCache.size >= this._firebaseCacheMax && !this._firebaseCache.has(year)) {
                                this._firebaseCache.delete(this._firebaseCache.keys().next().value);
                            }
                            this._firebaseCache.set(year, { data: JSON.parse(JSON.stringify(firebaseLogs)), fromCache, timestamp: Date.now() });
                        }

                        // 병합 결과를 localStorage에 저장 — 위에서 붙인 ID 도 여기서 함께 쓰인다(올리기 전, toUpload 와 같은 객체)
                        localStorage.setItem(yearStorageKey, JSON.stringify(merged.data));
                        this.log(` Firebase 데이터를 localStorage에 캐싱 (올릴 기록 ${(merged.toUpload || []).length}건)`);

                        // 병합이 이 PC 사본을 고른 미업로드 기록만 올린다(전체가 아니다 — 전체를 올리면 다른 PC 의 수정을 옛 사본으로 덮는다).
                        // 30초 캐시·SDK 캐시(fromCache)로 병합했으면 올리지 않는다 — 그 사이 다른 PC 가 고친 것을 못 봤을 수 있다. 다음 읽기에서 올린다
                        if (!cacheValid && !fromCache) this.uploadAfterLoad(year, merged.toUpload || []);
                        // SDK 캐시로 읽어 못 올렸다 — 온라인 복귀 때 다시 읽게 건다(안 걸면 이 연도를 다시 열 때까지 안 올라간다)
                        else if (!cacheValid && (merged.toUpload || []).length) this._handleCloudSyncFailure();
                    } else {
                        this.log(` Firebase에 데이터 없음, localStorage 확인`);
                        // Firebase에 데이터가 없으면 localStorage 확인
                        this.sampleLogs = this.safeParseArray(yearStorageKey);
                        // 정말 빈 클라우드면(읽기 실패·캐시 아님) 아직 올린 적 없는 기록을 올린다 — 올린 적 있는 기록은 다른 PC 가 지운 것이다.
                        // ID 없는 옛 접수는 저장이 ID 를 붙인 뒤에 올라간다(여기서 올리면 클라우드가 다른 ID 를 붙인다)
                        if (!cacheValid && !readError && !fromCache) {
                            this.uploadAfterLoad(year, this.sampleLogs.filter(l => l && !l.syncedAt && window.YearBucketMerge.idKey(l.id)));
                        } else if (!cacheValid && this.sampleLogs.some(l => window.SyncUtils?.isPendingUpload?.(l))) {
                            this._handleCloudSyncFailure(); // 읽지 못해 못 올렸다 — 위와 같다
                        }
                    }
                } catch (error) {
                    (window.logger?.error || console.error)('Firebase 로드 실패:', error);
                    // Firebase 로드 실패 시 localStorage 폴백
                    this.sampleLogs = this.safeParseArray(yearStorageKey);
                }
            } else {
                this.log(` Firebase 비활성화, localStorage에서 로드`);
                // Firebase가 비활성화되어 있으면 localStorage에서 로드
                this.sampleLogs = this.safeParseArray(yearStorageKey);
            }

            this.log(` 최종 sampleLogs 설정:`, this.sampleLogs.length, '건');
            // 공통 마이그레이션 적용
            this.sampleLogs = this.migrateCompletedField(this.sampleLogs);

            // 추가 마이그레이션 (서브클래스 hook)
            const migrations = this.getAdditionalMigrations();
            for (const migrate of migrations) {
                const result = migrate(this.sampleLogs);
                if (result) this.sampleLogs = result;
            }

            // 후처리 hook (예: water의 smartMerge)
            const processed = this.onAfterLoad(this.sampleLogs, year);
            if (processed) this.sampleLogs = processed;
            this._staleTargetIds = null;   // 다시 읽었다 — 다른 창이 먼저 저장한 대상도 이제 최신이다 (markStaleTargets)
            this.markBucketSynced({ year }); // 다음 저장의 3자 병합 기준 — 위 쓰기·읽기 뒤 await 없이 이어져 저장소와 같다

            // UI 업데이트 (기본 필터 적용)
            this.filterAndRenderLogs();
            this.updateRecordCount();

            // 다음 접수번호 설정 (서브클래스에서 구현된 경우)
            // 편집 중에는 건드리지 않는다 — 수정 모드에서 사용자가 보고 있는 원본/입력값을
            // 자동생성 번호로 덮어써 "접수번호가 멋대로 바뀐다"가 된다 (SAMPL-1-147)
            if (!this.isEditing() && typeof this.generateNextReceptionNumber === 'function') {
                const nextNumber = this.generateNextReceptionNumber();
                const receptionNumberInput = document.getElementById('receptionNumber');
                if (receptionNumberInput && nextNumber) {
                    receptionNumberInput.value = nextNumber;
                    receptionNumberInput.dataset.baseNumber = nextNumber;
                }
            }

            if (superseded()) return;
            // FileAPI 경로 업데이트
            if (this.FileAPI) {
                await this.FileAPI.updateAutoSavePath(year);
            }

            // 자동 저장 트리거
            this.triggerAutoSave();

            this.log(`✅ ${year}년 데이터 로드 완료:`, this.sampleLogs.length, '건');
        } catch (error) {
            (window.logger?.error || console.error)('데이터 로드 실패:', error);
            this.showToast('데이터 로드 실패', 'error');
        }
    }

    /** 다시 읽은 뒤 이 PC 의 미업로드 기록을 올린다. 올렸으면 30초 캐시를 버린다 — 옛 응답으로 같은 기록을 또 올리지 않게 */
    uploadAfterLoad(year, records) {
        if (!records.length || !window.firestoreDb?.isEnabled()) return;
        this.uploadRecords(records, year).then(ok => { if (ok) this._firebaseCache.delete(year); });
    }

    /**
     * 클라우드 동기화
     * @param {string} year - 연도
     * @param {Array} localLogs - 로컬 로그 데이터
     */
    async syncWithCloud(year, localLogs) {
        if (!window.firebaseConfig?.isEnabled()) {
            return;
        }

        // Promise-based lock: 이미 동기화 중이면 기존 작업 완료 대기
        if (this.cloudSyncPromise) {
            this.log('⏳ 기존 동기화 작업 대기 중...');
            await this.cloudSyncPromise;
            return;
        }

        this.cloudSyncPromise = (async () => {
            this.isCloudSyncing = true;
            this.log('☁️ 클라우드 동기화 시작');

            try {
                // SAMPL-1-80: loadFromFirebase는 { data, fromCache } 반환
                const { data: firebaseLogs, fromCache } = await this.loadFromFirebase(year);

                if (firebaseLogs && firebaseLogs.length > 0) {
                    // Firebase fetch 중 saveLogs()가 this.sampleLogs를 변경했을 수 있으므로
                    // 스냅샷(localLogs) 대신 현재 this.sampleLogs를 로컬 기준으로 사용
                    const currentLogs = this.sampleLogs;
                    // SAMPL-1-80: fromCache(불완전 가능) 읽기에서는 cross-device 삭제 보류
                    const mergedLogs = this.smartMerge(currentLogs, firebaseLogs, { allowDeletions: !fromCache });

                    if (mergedLogs.length !== currentLogs.length ||
                        this.hasChanges(currentLogs, mergedLogs)) {

                        // 메모리는 이 창이 보고 있는 연도다 — 다른 연도 키에 쓰지 않는다
                        if (String(year) !== String(this.selectedYear)) return;
                        this.sampleLogs = mergedLogs;
                        // 다른 창이 그 사이 저장한 것을 덮지 않게 병합해 쓴다. 용량 초과·충돌이면 쓰지 않고 되돌린다
                        if (!this.writeYearBucket()) {
                            (window.logger?.warn || console.warn)('동기화 결과를 로컬에 쓰지 못함:', this._saveFailure);
                            this.sampleLogs = currentLogs;
                            return;
                        }
                        this.log('✅ 클라우드 데이터 병합 완료');
                    }
                }
            } finally {
                this.isCloudSyncing = false;
                this.cloudSyncPromise = null;
            }
        })();

        await this.cloudSyncPromise;
    }

    /**
     * Firebase에서 데이터 로드
     * @param {string} year - 연도
     */
    /**
     * 클라우드의 접수번호 레코드를 읽는다 (SAMPL-1-167에서 토양에 만들고
     * SAMPL-1-170에서 5개 타입 공용으로 올렸다).
     *
     * ⚠️ **읽기 실패와 "0건"을 구별해서 돌려준다.** 그 둘을 섞으면 실패한 조회가
     *    "겹치는 번호 없음"으로 통과해, 중복 검사가 있으나 마나가 된다.
     *
     * @param {string|number} year
     * @param {number} [timeoutMs]
     * @returns {Promise<{records: Array<Object>|null, unavailable: boolean, reason: string}>}
     */
    async fetchCloudReceptionRecords(year, timeoutMs = CLOUD_PRECHECK_TIMEOUT_MS) {
        if (!window.firebaseConfig?.isEnabled?.()) {
            // 클라우드를 쓰지 않는 설치본 — 확인할 것이 없다. 경고할 일도 아니다.
            return { records: null, unavailable: false, reason: 'disabled' };
        }

        // ⚠️ **`loadFromFirebase`를 쓰지 않는다.** 그 메서드는 오류를 내부에서 삼키고
        //    `{ data: [] }`를 돌려준다(`BaseSampleManager.js:583`). 그러면 네트워크 오류가
        //    "클라우드에 0건"으로 보여 **중복 검사가 조용히 통과**한다 — 이 티켓이
        //    막으려는 바로 그 실패다(독립 리뷰 MAJOR). 읽기 성공 여부를 알아야 하므로
        //    `firestoreDb`를 직접 부른다.
        const db = window.firestoreDb;
        // 둘 중 **하나라도** 있으면 읽을 수 있다. `getAll`만 요구하면
        // `getAllWithMeta`만 있는 구현을 `no-db`로 잘못 처리한다 (독립 리뷰 🟡).
        if (!db || (typeof db.getAll !== 'function' && typeof db.getAllWithMeta !== 'function')) {
            return { records: null, unavailable: true, reason: 'no-db' };
        }

        let timer = null;
        try {
            // ⚠️ 상한이 없으면 네트워크가 느릴 때 등록 버튼이 영영 반응하지 않는다.
            //    현장에서 그것은 앱이 죽은 것과 같다.
            const timeout = new Promise((resolve) => {
                // ⚠️ 타이머를 잡아 두고 finally에서 끈다. 안 끄면 제출마다 타이머가 쌓인다.
                timer = setTimeout(() => resolve({ __timedOut: true }), timeoutMs);
            });
            const read = (typeof db.getAllWithMeta === 'function')
                // ⚠️ `getAllWithMeta`도 **오류를 삼켜** `{ documents: [] }`를 돌려준다
                //    (`firestore-db.js`의 catch). 그것을 성공한 빈 결과로 받으면
                //    실패한 조회가 "클라우드에 겹치는 번호 없음"으로 통과한다 —
                //    이 계열 티켓이 막으려는 바로 그 실패다. `error`가 붙어 오면
                //    읽지 못한 것으로 본다 (SAMPL-1-169 독립 리뷰 MAJOR).
                ? db.getAllWithMeta(this.moduleKey, parseInt(String(year), 10))
                    .then((r) => {
                        if (r && r.error) return null;
                        return (r && Array.isArray(r.documents)) ? r.documents : null;
                    })
                : db.getAll(this.moduleKey, parseInt(String(year), 10));

            const res = await Promise.race([read, timeout]);
            if (res && res.__timedOut) {
                return { records: null, unavailable: true, reason: 'timeout' };
            }
            if (!Array.isArray(res)) {
                // 배열이 아니면 읽었다고 볼 수 없다 — 빈 배열과 구별한다
                return { records: null, unavailable: true, reason: 'bad-response' };
            }
            return { records: res, unavailable: false, reason: 'ok' };
        } catch (err) {
            (window.logger?.warn || console.warn)('[접수번호] 클라우드 확인 실패', err);
            return { records: null, unavailable: true, reason: 'error' };
        } finally {
            if (timer !== null) clearTimeout(timer);
        }
    }

    async loadFromFirebase(year) {
        try {
            this.log(` Firebase getAll 호출 - moduleKey: ${this.moduleKey}, year: ${year}`);
            this.log(` Firebase 상태:`, {
                isEnabled: window.firestoreDb?.isEnabled ? window.firestoreDb.isEnabled() : 'isEnabled 메서드 없음',
                getAll: typeof window.firestoreDb?.getAll,
                firestoreDb: !!window.firestoreDb
            });

            // SAMPL-1-80: fromCache 메타 포함 조회 (있으면) — 불완전 캐시 읽기 시 삭제 보류 판단용
            let data, fromCache = false, res = null;
            if (typeof window.firestoreDb?.getAllWithMeta === 'function') {
                res = await window.firestoreDb.getAllWithMeta(this.moduleKey, parseInt(year, 10));
                data = res.documents;
                fromCache = res.fromCache === true;
            } else {
                data = await window.firestoreDb.getAll(this.moduleKey, parseInt(year, 10));
            }
            this.log(` Firebase 응답:`, data ? `${data.length}건 (fromCache=${fromCache})` : 'null/undefined');
            this.log(` Firebase 데이터 샘플:`, data && data.length > 0 ? data[0] : 'No data');
            return { data: data || [], fromCache, error: res?.error };
        } catch (error) {
            console.error(`[${this.moduleName}] Firebase 로드 오류 상세:`, error);
            (window.logger?.error || console.error)('Firebase 로드 실패:', error);
            return { data: [], fromCache: false, error };
        }
    }

    /**
     * 스마트 병합 - utils.js의 함수 사용
     */
    /**
     * 병합에서 드러난 접수번호 충돌을 담당자에게 알린다 (SAMPL-1-166).
     *
     * 접수번호는 **분석결과 매칭 키**다. 같은 번호가 둘이면 어느 시료의 결과인지
     * 확정할 수 없고, 라벨·흙토람 내보내기·대장 출력도 어긋난다.
     *
     * ⚠️ **같은 충돌을 반복해서 띄우지 않는다.** 병합은 화면을 열 때마다 일어나므로
     *    매번 토스트를 띄우면 담당자가 곧 무시하게 된다 — 그러면 알림이 없는 것과 같다.
     * @param {Array<{landClass1: string, receptionNumber: string, ids: Array<string>}>} [conflicts]
     */
    notifyReceptionConflicts(conflicts) {
        if (!Array.isArray(conflicts) || conflicts.length === 0) return;
        this._seenReceptionConflicts = this._seenReceptionConflicts || new Set();

        const fresh = conflicts.filter((c) => {
            // ⚠️ 억제 키에 **충돌한 레코드 id까지** 넣는다 (독립 리뷰 MAJOR).
            //    `경지구분/번호`만 쓰면, 담당자가 고친 뒤 **다른 레코드가 같은 번호로
            //    다시 겹쳐도** 같은 키라 영원히 침묵한다 — 재발을 놓치는 것이
            //    이 기능이 막으려는 바로 그 실패다.
            const ids = [...(c.ids || [])].map(String).sort().join('|');
            const key = `${c.landClass1}/${c.receptionNumber}/${ids}`;
            if (this._seenReceptionConflicts.has(key)) return false;
            this._seenReceptionConflicts.add(key);
            return true;
        });
        if (fresh.length === 0) return;

        const list = fresh.slice(0, 3)
            .map((c) => `${c.landClass1} ${c.receptionNumber}`)
            .join(', ');
        const more = fresh.length > 3 ? ` 외 ${fresh.length - 3}종` : '';
        (window.logger?.warn || console.warn)(
            `[${this.moduleKey}] 동기화에서 접수번호 충돌을 발견했습니다`, fresh
        );
        this.showToast(
            `접수번호가 겹칩니다: ${list}${more}. 설정 → 접수번호 정합성 점검에서 확인하세요.`,
            'warning'
        );
    }

    smartMerge(localData, firebaseData, options = {}) {
        if (window.SyncUtils?.smartMerge) {
            // SyncUtils.smartMerge는 { data, hasChanges, ... } 객체를 반환하므로
            // 배열 계약을 유지하기 위해 data를 언래핑한다 (객체를 그대로 쓰면 데이터 손상)
            const result = window.SyncUtils.smartMerge(localData, firebaseData, options);
            // ⚠️ **번호 충돌을 조용히 넘기지 않는다** (SAMPL-1-166).
            //    이 병합은 id 기준이라 id가 다르고 접수번호가 같은 두 레코드는 둘 다 살아남는다.
            //    실제로 그렇게 새어 들어온 중복이 담당자 데이터에서 3종 6건 발견됐고,
            //    아무도 그것을 알지 못한 채 몇 달이 지났다.
            //    등록을 막지는 않는다(오프라인 우선 설계) — 대신 **그 자리에서 알린다.**
            this.notifyReceptionConflicts(result?.receptionConflicts);
            return Array.isArray(result) ? result : (result?.data || []);
        }
        // 폴백: id 기준 union merge (로컬 우선 — Firebase만 반환하면 로컬 변경 유실)
        const map = new Map();
        const noId = [];
        [...(firebaseData || []), ...(localData || [])].forEach(item => {
            if (item?.id) map.set(String(item.id), item);
            else if (item) noId.push(item);
        });
        return [...Array.from(map.values()), ...noId];
    }

    /**
     * 데이터 변경 감지 (최적화: 배열의 경우 id/updatedAt만 비교)
     */
    hasChanges(data1, data2) {
        if (!Array.isArray(data1) || !Array.isArray(data2)) {
            return JSON.stringify(data1) !== JSON.stringify(data2);
        }
        if (data1.length !== data2.length) return true;
        for (let i = 0; i < data1.length; i++) {
            if (data1[i].id !== data2[i].id) return true;
            if (data1[i].updatedAt !== data2[i].updatedAt) return true;
        }
        return false;
    }

    // ========================================
    // 자동 저장
    // ========================================

    /**
     * 자동 저장 초기화
     */
    async initAutoSave() {
        if (!this.FileAPI || !window.isElectron) {
            return;
        }

        // SampleUtils가 있으면 사용
        if (window.SampleUtils?.initAutoSave) {
            await window.SampleUtils.initAutoSave({
                moduleKey: this.moduleKey,
                moduleName: this.moduleName,
                FileAPI: this.FileAPI,
                currentYear: this.selectedYear,
                log: (...args) => this.log(...args),
                showToast: window.showToast
            });

            // 자동 저장 파일에서 데이터 로드하는 함수
            window.loadFromAutoSaveFile = async () => {
                return await window.SampleUtils.loadFromAutoSaveFile(this.FileAPI, (...args) => this.log(...args));
            };
        } else {
            // 폴백: 기본 자동 저장 처리
            try {
                const savedData = await this.FileAPI.loadAutoSave();
                if (savedData) {
                    this.lastSavedDataHash = this.hashData(savedData);
                }
            } catch (error) {
                this.log('자동 저장 데이터 로드 실패:', error);
            }
        }
    }

    /**
     * 자동 저장 트리거
     */
    triggerAutoSave() {
        if (!this.FileAPI || !window.isElectron) {
            return;
        }

        // 기존 타이머 클리어
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
        }

        // 3초 후 저장
        this.autoSaveTimer = setTimeout(() => {
            this.performAutoSave();
        }, 3000);
    }

    /**
     * 자동 저장 수행
     */
    async performAutoSave() {
        try {
            // 자동 저장 활성화 여부 확인
            const enabledKey = `${this.moduleKey}AutoSaveEnabled`;
            if (localStorage.getItem(enabledKey) !== 'true') return;

            const currentDataHash = this.hashData(this.sampleLogs);

            // 데이터가 변경된 경우만 저장
            if (currentDataHash !== this.lastSavedDataHash) {
                const target = await this.prepareAutoSave();
                if (!target) return;
                // 해시는 실제로 쓰는 목록에서 — 확인을 기다리는 사이 목록이 바뀌었을 수 있다
                const writtenHash = this.hashData(target.logs);
                if (writtenHash === this.lastSavedDataHash) return;
                const content = JSON.stringify({
                    version: '2.0',
                    exportDate: new Date().toISOString(),
                    totalRecords: target.logs.length,
                    data: target.logs
                }, null, 2);
                const result = await this.FileAPI.autoSave(content, target.path);

                if (result) {
                    this.lastSavedDataHash = writtenHash;
                    this.log('✅ 자동 저장 완료');
                }
            }
        } catch (error) {
            this.log('자동 저장 실패:', error);
        }
    }

    /**
     * 자동저장에 쓸 묶음 — 같은 연도의 경로와 목록 (SAMPL-1-227). 쓰는 쪽은 이 경로에 이 목록을 쓴다.
     * 확인(canWriteAutoSave)을 기다리는 사이 연도가 바뀌면 바뀐 연도의 경로부터 다시 확인한다.
     * @returns {Promise<{path: string | null, logs: Array} | null>} 쓰지 말아야 하면 null
     */
    async prepareAutoSave() {
        if (localStorage.getItem(`${this.moduleKey}AutoSaveEnabled`) !== 'true') return null;
        for (let attempt = 0; attempt < 3; attempt++) {
            const year = String(this.selectedYear);
            // 메모리 목록이 이 연도의 것인가 — 연도를 바꾸고(되돌아온 경우도) 아직 읽는 중이면 아니다. 읽기를 마치면 다시 저장된다
            const ours = () => String(this.selectedYear) === year && this._bucketBase?.year === year;
            if (!ours()) return null;
            if (window.isElectron && this.FileAPI) {
                // 폴더를 고른 흐름은 초기화 때의 연도로 경로를 잡는다 — 보고 있는 연도의 파일로 맞춘다
                const yearPath = await window.electronAPI.getAutoSavePath(this.FileAPI.sampleType, year);
                if (!ours()) continue;
                this.FileAPI.autoSavePath = yearPath;
            }
            if (!(await this.canWriteAutoSave())) return null;
            const path = this.FileAPI?.autoSavePath ?? null;
            if (window.isElectron && path !== this._autoSaveCheckedPath) continue; // 다른 경로를 확인했다 — 지금 경로부터 다시
            return { path, logs: JSON.parse(JSON.stringify(this.sampleLogs)) };
        }
        return null;
    }

    /**
     * 자동저장 파일을 지금 목록으로 덮어도 되는지 (SAMPL-1-227). 새 PC 에서 기존 백업 폴더를 고르면 빈 목록이 백업을 덮었다.
     * - 이 PC 에 한 번도 저장한 적 없는 빈 목록은 쓰지 않는다. 파일에 접수가 있으면 복원한다.
     * - 이 세션에서 이 경로에 처음 쓸 때 파일을 읽는다: 못 읽거나 깨졌으면 쓰지 않고, 지금 목록에 없는 접수가 있으면 묻는다.
     * @returns {Promise<boolean>}
     */
    async canWriteAutoSave() {
        if (localStorage.getItem(`${this.moduleKey}AutoSaveEnabled`) !== 'true') return true; // 꺼져 있으면 쓰는 쪽이 멈춘다
        const unsavedEmpty = this.sampleLogs.length === 0 && localStorage.getItem(this.getStorageKey(this.selectedYear)) === null;
        const filePath = this.FileAPI?.autoSavePath;
        if (!window.isElectron || !filePath) return !unsavedEmpty;
        if (this._autoSaveCheckedPath === filePath) return !unsavedEmpty;
        // 겹친 저장(토글·지연 저장)이 같은 확인창을 두 번 띄우지 않게 진행 중인 확인을 함께 쓴다.
        // 빈 목록의 복원 확인은 쓰기를 허락하지 않으므로, 그 사이 접수한 뒤의 저장은 따로 확인한다
        if (this._autoSaveCheck?.path !== filePath || this._autoSaveCheck.unsavedEmpty !== unsavedEmpty) {
            const promise = this._checkAutoSaveFile(filePath, unsavedEmpty)
                .finally(() => { if (this._autoSaveCheck?.promise === promise) this._autoSaveCheck = null; });
            this._autoSaveCheck = { path: filePath, unsavedEmpty, promise };
        }
        return this._autoSaveCheck.promise;
    }

    /** @param {string} filePath @param {boolean} unsavedEmpty @returns {Promise<boolean>} */
    async _checkAutoSaveFile(filePath, unsavedEmpty) {
        // 응답을 기다리는 사이 연도·경로가 바뀌면 이 확인은 버린다 — 바뀐 쪽은 다음 저장이 따로 확인한다
        const year = String(this.selectedYear);
        const bucketYear = this._bucketBase?.year;
        const moved = () => String(this.selectedYear) !== year || this.FileAPI?.autoSavePath !== filePath || this._bucketBase?.year !== bucketYear;
        const res = await window.electronAPI.readFile(filePath).catch(() => null);
        if (moved()) return false;
        let records = [];
        if (res?.success) {
            try {
                const parsed = JSON.parse(res.content || '[]');
                records = Array.isArray(parsed) ? parsed : parsed?.data;
            } catch { records = null; }
            if (!Array.isArray(records)) {
                this.showToast(`자동 저장 파일이 손상되어 덮어쓰지 않았습니다:\n${filePath}`, 'error');
                return false;
            }
        } else if (!res?.notFound) {
            this.showToast(`자동 저장 파일을 읽지 못해 덮어쓰지 않았습니다:\n${filePath}`, 'error');
            return false;
        }
        if (unsavedEmpty) {
            // 폴더를 고른 흐름은 초기화 때의 연도로 경로를 잡는다 — 보고 있는 연도의 파일일 때만 복원한다
            const yearPath = await window.electronAPI.getAutoSavePath(this.FileAPI.sampleType, year);
            if (!records.length || yearPath !== filePath || moved()) return false;
            // 기다리는 사이 이 연도에 접수했으면 복원하지 않는다 — 다음 저장이 그 목록으로 다시 확인한다
            if (this.sampleLogs.length || localStorage.getItem(this.getStorageKey(year)) !== null) return false;
            const prepare = (d) => this.getAdditionalMigrations().reduce((out, m) => m(out) || out, d);
            if (await this.restoreFromAutoSave(records, prepare)) {
                this._autoSaveCheckedPath = filePath;
                this.filterAndRenderLogs();
                if (this.receptionNumberInput) this.receptionNumberInput.value = this.generateNextReceptionNumber();
                this.showToast(`자동 저장 파일에서 ${records.length}건을 불러왔습니다.`, 'success');
            }
            return false;
        }
        // ID 가 있는 접수는 ID 로, 옛 ID 없는 접수는 접수번호로 지금 목록에 있는지 본다. 같은 접수라도 파일 쪽을 더 나중에 고쳤으면 잃는 것으로 센다
        const byId = new Map(this.sampleLogs.map(l => [String(l?.id), l]));
        const numbers = new Set(this.sampleLogs.map(l => String(l?.receptionNumber)));
        const missing = records.filter(r => {
            if (!r) return false;
            if (r.id == null) return !numbers.has(String(r.receptionNumber));
            const local = byId.get(String(r.id));
            return !local || (r.updatedAt && String(r.updatedAt) > String(local.updatedAt || ''));
        }).length;
        if (missing && !confirm(`선택한 자동 저장 파일에 지금 목록에 없거나 더 나중에 고친 접수 ${missing}건이 있습니다.\n${filePath}\n\n`
            + `[확인] 지금 목록(${this.sampleLogs.length}건)으로 덮어씁니다 — 그 ${missing}건은 파일에서 사라집니다.\n`
            + '[취소] 파일을 그대로 두고 자동 저장을 끕니다.')) {
            localStorage.setItem(`${this.moduleKey}AutoSaveEnabled`, 'false');
            const toggle = /** @type {HTMLInputElement | null} */ (document.getElementById('autoSaveToggle'));
            if (toggle) toggle.checked = false;
            window.SampleUtils?.updateAutoSaveStatus?.('inactive');
            return false;
        }
        this._autoSaveCheckedPath = filePath;
        return true;
    }

    /**
     * 데이터 해시 생성
     */
    hashData(data) {
        const str = JSON.stringify(data);
        let hash = 5381;
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) + hash) + str.charCodeAt(i);
            hash = hash & hash; // Convert to 32bit integer
        }
        return hash.toString();
    }

    // ========================================
    // UI 관리
    // ========================================

    /**
     * UI 초기화
     */
    initUI() {
        // DOM 요소 캐싱
        this.cacheElements();

        // 뷰 초기화
        this.initViews();

        // 페이지네이션 초기화
        this.initPagination();

        // 이벤트 위임 설정
        this.setupTableEventDelegation();
    }

    /**
     * 테이블 이벤트 위임 설정 (메모리 효율적인 이벤트 처리)
     */
    setupTableEventDelegation() {
        if (!this.tableBody || !window.EventDelegator) return;

        this.tableDelegator = new window.EventDelegator(this.tableBody);

        // 수정 버튼
        this.tableDelegator.on('click', '.btn-edit', (e, target) => {
            const id = target.dataset.id;
            if (id) this.editSample(id);
        });

        // 삭제 버튼
        this.tableDelegator.on('click', '.btn-delete', (e, target) => {
            const id = target.dataset.id;
            if (id && confirm('이 항목을 삭제하시겠습니까?')) {
                this.deleteSample(id);
            }
        });

        // 완료 토글 버튼
        this.tableDelegator.on('click', '.btn-complete', (e, target) => {
            const id = target.dataset.id;
            if (id && typeof this.toggleComplete === 'function') {
                this.toggleComplete(id);
            }
        });

        // 판정 토글 버튼
        this.tableDelegator.on('click', '.btn-result', (e, target) => {
            const id = target.dataset.id;
            if (id && typeof this.toggleResult === 'function') {
                this.toggleResult(id);
            }
        });

        // 접수번호 클릭 (편집)
        this.tableDelegator.on('click', '.btn-link.edit-btn', (e, target) => {
            e.preventDefault();
            const row = target.closest('tr');
            const editBtn = row?.querySelector('.btn-edit');
            const id = editBtn?.dataset.id;
            if (id) this.editSample(id);
        });
    }

    /**
     * 리소스 정리 (메모리 누수 방지)
     */
    destroy() {
        window.removeEventListener?.('storage', this._bucketStorageHandler);
        window.removeEventListener?.('pageshow', this._bucketPageShowHandler);
        // 이벤트 위임 정리
        if (this.tableDelegator) {
            this.tableDelegator.destroy();
            this.tableDelegator = null;
        }

        // 자동 저장 타이머 정리
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
            this.autoSaveTimer = null;
        }

        // hashchange 리스너 해제 (익명 핸들러 누수 방지)
        if (this._hashChangeHandler) {
            window.removeEventListener('hashchange', this._hashChangeHandler);
            this._hashChangeHandler = null;
        }

        // Firebase 캐시/페이지네이션/싱크 프로미스 정리
        this._firebaseCache.clear();
        this.pagination = null;
        this.cloudSyncPromise = null;

        // 참조 정리
        this.form = null;
        this.tableBody = null;
        this.emptyState = null;
        this.recordCountEl = null;
    }

    /**
     * DOM 요소 캐싱
     */
    cacheElements() {
        this.form = document.getElementById('sampleForm');
        this.tableBody = document.getElementById('sampleTableBody');
        this.emptyState = document.querySelector('.empty-state');
        this.recordCountEl = document.getElementById('recordCount');
    }

    /**
     * 뷰 전환
     * @param {string} viewName - 뷰 이름
     */
    switchView(viewName) {
        const views = document.querySelectorAll('.view');
        const navItems = document.querySelectorAll('.nav-btn');

        views.forEach(view => view.classList.remove('active'));
        navItems.forEach(nav => nav.classList.remove('active'));

        const targetView = document.getElementById(`${viewName}View`);
        const targetNav = document.querySelector(`.nav-btn[data-view="${viewName}"]`);

        if (targetView) targetView.classList.add('active');
        if (targetNav) targetNav.classList.add('active');

        // 목록 뷰로 전환 시 변경된 경우에만 테이블 새로고침 (PER-5)
        if (viewName === 'list' && this.listViewStale) {
            this.filterAndRenderLogs();
            this.listViewStale = false;
        }
    }

    /**
     * 레코드 수 업데이트
     */
    updateRecordCount() {
        if (!this.recordCountEl) return;
        const total = this.sampleLogs.length;
        const incomplete = this.sampleLogs.filter(log => !log.isComplete).length;
        if (incomplete > 0) {
            this.recordCountEl.textContent = `${total}건 (미완료 ${incomplete}건)`;
        } else {
            this.recordCountEl.textContent = `총 ${total}건`;
        }
    }

    /**
     * 토스트 메시지 표시
     */
    showToast(message, type = 'info') {
        if (window.showToast) {
            window.showToast(message, type);
        }
    }

    // ========================================
    // 이벤트 리스너
    // ========================================

    /**
     * 이벤트 리스너 설정
     */
    setupEventListeners() {
        // 네비게이션
        this.setupNavigation();

        // 폼 이벤트
        this.setupFormEvents();

        // 연도 선택
        this.setupYearSelection();

        // 전화번호 포맷팅
        this.setupPhoneFormatting();

        // 수령 방법 선택
        this.setupReceptionMethod();
    }

    /**
     * 네비게이션 이벤트 설정
     */
    setupNavigation() {
        const navItems = document.querySelectorAll('.nav-btn');
        navItems.forEach(item => {
            item.addEventListener('click', () => {
                const viewName = item.dataset.view;
                this.switchView(viewName);
            });
        });
    }

    /**
     * 폼 이벤트 설정
     */
    setupFormEvents() {
        if (this.form) {
            this.form.addEventListener('submit', (e) => {
                e.preventDefault();
                // 비동기 제출의 오류 경계 — 예외가 처리되지 않은 Promise로 사라지지 않게
                Promise.resolve(this.submitForm()).catch((err) => {
                    (window.logger?.error || console.error)('[submitForm] 저장 실패:', err);
                    this.showToast('저장 중 오류가 발생했습니다. 다시 시도해 주세요.', 'error');
                });
            });

            // 취소 버튼
            const cancelBtn = document.getElementById('cancelBtn');
            if (cancelBtn) {
                cancelBtn.addEventListener('click', () => {
                    this.resetForm();
                    this.editingId = null;
                    this.switchView('register');
                });
            }
        }
    }

    /** 지운 레코드가 고치던 레코드(그룹 수정이면 그 구성원)면 수정을 취소한다 — 남기면 저장할 때 되살아난다 */
    _cancelEditIfDeleted(ids) {
        const gone = new Set(ids.map(String));
        if (gone.has(String(this.editingId)) || (this.editingGroupIds || []).some(id => gone.has(String(id)))) {
            this.cancelEditMode();
        }
    }

    /**
     * 가져온 대장이 고치던 기록을 바꿀 수 있는가. 대체 가져오기는 객체가 전부 새것이라 항상 그렇다.
     * 병합은 기존 객체를 그대로 두고 새 ID 만 앞에 붙이므로, 고치던 기록이 그 객체 그대로이고
     * 새로 붙은 기록이 같은 groupId 도 같은 id(String 비교)도 아니면 폼을 둔다 — 그룹 저장은 같은 groupId 를 전부 갈아 끼워서
     * 같은 그룹으로 붙은 새 기록은 삼켜진다.
     */
    importTouchesEdit(data) {
        const editIds = new Set([this.editingId, ...(this.editingGroupIds || [])].filter(Boolean).map(String));
        const current = new Set(this.sampleLogs);
        const edited = this.sampleLogs.filter(l => editIds.has(String(l.id)));
        if (edited.length === 0) return true;
        if (!edited.every(l => data.includes(l))) return true;
        const groupIds = new Set(edited.map(l => l.groupId).filter(Boolean));
        // 새로 붙은 기록이 같은 그룹이거나, 저장이 String 비교로 찾는 id 와 겹치면(병합은 id 를 엄격 비교해 1 과 "1" 이 둘 다 남는다)
        return data.some(l => !current.has(l)
            && (editIds.has(String(l.id)) || (l.groupId && groupIds.has(l.groupId))));
    }

    /** JSON 가져오기의 setData — 고치던 기록이 바뀔 수 있으면 수정을 취소하고 알린다 */
    /** @param {Array} data 새 목록 @param {Array} [imported] 그중 파일에서 가져온 접수 — 다음 저장에서 「이 창이 넣은 것」으로 본다 */
    applyImportedLogs(data, imported = []) {
        if (this.isEditing() && this.importTouchesEdit(data)) {
            this.cancelEditMode();
            this.showToast('가져오기로 고치던 기록이 바뀌어 수정을 취소했습니다.', 'info');
        }
        this.sampleLogs = data;
        // 기준과 같은 백업이라도 「손대지 않은 접수」가 아니다 — 다른 창이 지웠으면 조용히 빼지 않고 충돌로 알린다
        this._explicitIds = new Set((imported || []).map(r => window.YearBucketMerge.idKey(r?.id)).filter(Boolean));
    }

    /**
     * 편집 취소 — 타입별 정식 편집 해제 API (SAMPL-1-147)
     * soil은 동일 구현, pesticide는 구분/필지 정리를 더한 확장 구현으로 오버라이드한다.
     */
    cancelEditMode() {
        this.resetForm();
    }

    /**
     * 편집 중 연도 변경 가드 (SAMPL-1-147)
     * 연도를 바꾸면 sampleLogs가 교체되어 편집 대상이 사라진다 → 확인 후 편집을 명시적으로 해제한다.
     * @param {HTMLSelectElement} selectEl - 변경된 연도 셀렉트
     * @param {string} newYear - 변경 전에 캡처한 새 연도
     * @returns {boolean} 연도 변경을 계속할지 여부
     */
    confirmYearChangeWhileEditing(selectEl, newYear) {
        if (!this.isEditing()) return true;

        if (!confirm('수정 중인 내용이 있습니다. 연도를 변경하면 수정이 취소됩니다. 계속하시겠습니까?')) {
            if (selectEl && this.selectedYear) selectEl.value = this.selectedYear;  // 셀렉트 원복
            return false;
        }

        this.cancelEditMode();
        // cancelEditMode → resetForm이 form.reset()으로 yearSelect를 되돌리므로(:1384-1387) 새 연도로 재설정.
        // 직후 syncYearSelects가 다시 세팅하므로 기능상 중복이지만, 순서 변경에 대한 방어로 남겨둔다.
        if (selectEl) selectEl.value = newYear;
        return true;
    }

    /**
     * 연도 선택 이벤트 설정
     */
    setupYearSelection() {
        const yearSelect = document.getElementById('yearSelect');
        const listYearSelect = document.getElementById('listYearSelect');

        // newYear 선캡처 필수 — yearSelect는 <form> 내부에 있어 가드의 resetForm()이
        // e.target.value를 구 연도로 되돌린다. 캡처 없이 읽으면 연도 변경이 무효화된다 (SAMPL-1-147)
        const handleYearChange = (e, selectEl) => {
            const newYear = e.target.value;
            if (!this.confirmYearChangeWhileEditing(selectEl, newYear)) return;  // 조기 return: syncYearSelects도 실행 안 함
            this.syncYearSelects(newYear);
            this.loadYearData(newYear);
        };

        if (yearSelect) {
            yearSelect.addEventListener('change', (e) => handleYearChange(e, yearSelect));
        }

        if (listYearSelect) {
            listYearSelect.addEventListener('change', (e) => handleYearChange(e, listYearSelect));
        }
    }

    /**
     * 전화번호 포맷팅 설정
     */
    setupPhoneFormatting() {
        const phoneInput = document.getElementById('phoneNumber');
        if (phoneInput && window.formatPhoneNumber) {
            phoneInput.addEventListener('input', (e) => {
                e.target.value = window.formatPhoneNumber(e.target.value);
            });
        }
    }

    /**
     * 수령 방법 버튼 설정
     */
    setupReceptionMethod() {
        const methodBtns = document.querySelectorAll('.method-btn');
        const methodInput = document.getElementById('receptionMethod');

        methodBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                methodBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                if (methodInput) {
                    methodInput.value = btn.dataset.value;
                }
            });
        });
    }

    // ========================================
    // 유틸리티 메서드
    // ========================================

    /**
     * 고유 ID 생성
     */
    generateId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return crypto.randomUUID();
        }
        return (typeof SampleUtils !== 'undefined' && SampleUtils.generateUUID) ? SampleUtils.generateUUID() : crypto.randomUUID();
    }

    /**
     * 화면 행이 가리키는 접수 값(dataset.id) (SAMPL-1-219). ID 가 있으면 String(id), ID 없는 옛 접수는 이 창에서
     * 그 객체에만 주는 값이다 — 객체에 붙이지 않으니 저장·내보내기로 나가지 않는다. 다시 읽거나 저장하면 객체가 바뀌어
     * 값도 바뀌므로 목록을 다시 그린 뒤의 값만 쓴다. 창마다 무작위 머리를 붙여 가져온 파일의 ID 와도 겹치지 않게 한다.
     * @param {any} log @returns {string}
     */
    rowRef(log) {
        if (!log) return '';
        if (window.YearBucketMerge.idKey(log.id)) return String(log.id);
        this._unnamedRefs = this._unnamedRefs || new WeakMap();
        let ref = this._unnamedRefs.get(log);
        if (!ref) {
            this._unnamedSeq = (this._unnamedSeq || 0) + 1;
            this._unnamedSalt = this._unnamedSalt || this.generateId();
            ref = `${BaseSampleManager.UNNAMED_REF}${this._unnamedSalt}/${this._unnamedSeq}`;
            this._unnamedRefs.set(log, ref);
        }
        return ref;
    }

    /** rowRef 로 접수를 찾는다 @param {unknown} ref */
    findLog(ref) {
        return this.sampleLogs.find(l => this.rowRef(l) === String(ref));
    }

    /** rowRef 가 ID 없는 접수에 준 값인가 @param {unknown} ref */
    isUnnamedRef(ref) {
        return !!this._unnamedSalt && String(ref).startsWith(`${BaseSampleManager.UNNAMED_REF}${this._unnamedSalt}/`);
    }

    /** 클라우드에서 지울 ID 만 — ID 없는 옛 접수는 클라우드에 없다 @param {Array<unknown>} refs @returns {string[]} */
    cloudIds(refs) {
        return refs.filter(r => window.YearBucketMerge.idKey(r) && !this.isUnnamedRef(r)).map(String);
    }

    /** 저장이 ID 없는 접수에 ID 를 붙인다 — renameRowRefs 가 쓸 수 있게 적어 둔다 @param {any} item @param {Array<any>} renamed */
    assignSavedId(item, renamed) {
        const id = this.generateId();
        renamed.push({ ref: this._unnamedRefs?.get(item), id, item });
        return id;
    }

    /**
     * 쓰기가 성공한 뒤, ID 를 받은 접수의 행 값을 그 ID 로 바꾼다 — 목록을 다시 그리지 않는 저장(완료·함수율 등) 뒤에도
     * 다른 행을 고를 수 있게. 옛 객체(아직 안 그린 쪽까지 페이지 나눔이 들고 있다)도 새 ID 를 가리키게 하고, 값을
     * 문자열로 든 곳(화면, 평탄화 행, 열린 우편발송일 창의 선택)은 바꿔 적는다 @param {Array<any>} renamed
     */
    renameRowRefs(renamed) {
        if (renamed.length === 0) return;
        this._unnamedRefs = this._unnamedRefs || new WeakMap();
        const to = new Map();
        for (const { ref, id, item } of renamed) {
            this._unnamedRefs.set(item, id);
            if (ref) to.set(ref, id);
        }
        if (to.size === 0) return;
        this.tableBody?.querySelectorAll?.('[data-id]').forEach(el => {
            const id = to.get(el.dataset.id);
            if (id) el.dataset.id = id;
        });
        for (const r of this.currentFlatRows || []) {
            const id = to.get(r._ref);
            if (id) r._ref = id;
        }
        for (const k of ['pendingMailDateIds', 'pendingMailDateIndices']) {
            if (Array.isArray(this[k])) this[k] = this[k].map(r => to.get(r) || r);
        }
    }

    /**
     * 수정 폼·분석결과처럼 접수를 ID 로 계속 가리킬 조작 전에 (SAMPL-1-219). ID 없는 옛 접수면 ID 를 붙여 곧바로
     * 저장한다 — 이 창만의 값(rowRef)을 폼 상태·분석결과 키·다른 창으로 넘기지 않는다.
     * @param {Array<unknown>} refs @returns {string[] | null} 그 접수들을 찾을 값(못 찾은 것은 그대로 — 호출자가 알린다).
     *   저장하지 못했으면 null(저장이 되돌리고 알렸다)
     */
    idsForEdit(refs) {
        const logs = refs.map(r => this.findLog(r));
        if (!logs.some(l => l && !window.YearBucketMerge.idKey(l.id))) return refs.map(String);
        if (!this.saveLogs()) return null; // 저장이 ID 를 붙이고, 그 객체의 rowRef 가 새 ID 가 된다(renameRowRefs)
        this.filterAndRenderLogs?.();
        return logs.map((l, i) => (l ? this.rowRef(l) : String(refs[i])));
    }

    /** idsForEdit 의 한 건 @param {unknown} ref @returns {string | null} */
    idForEdit(ref) {
        return this.idsForEdit([ref])?.[0] ?? null;
    }

    /**
     * 분석결과·흙토람 창에 고른 접수를 넘기기 전에. 고르지 않았으면 그 창이 이 연도 전부를 보므로 ID 없는 접수 전부에
     * ID 를 붙여 저장한다(그 창은 ID 로 결과를 적는다). 찾지 못한 이 창의 값은 넘기지 않는다 @returns {string[] | null}
     */
    idsForHandoff(picked) {
        const refs = picked.length ? picked
            : this.sampleLogs.filter(l => l && !window.YearBucketMerge.idKey(l.id)).map(l => this.rowRef(l));
        const ids = this.idsForEdit(refs);
        if (ids === null) return null;
        if (!picked.length) return [];
        const found = ids.filter(r => !this.isUnnamedRef(r));
        if (found.length === 0) { // 다 사라졌다 — 빈 선택(이 연도 전부)으로 넘기지 않는다
            this.notifyEditTargetMissing('handoff', { requestedIds: picked }, BaseSampleManager.PICK_TARGET_MISSING_MESSAGE);
            return null;
        }
        return found;
    }

    /**
     * 디버그 로그
     */
    log(...args) {
        if (this.debug) {
            (window.logger?.debug || console.log)(`[${this.moduleName}]`, ...args);
        }
    }

    /**
     * 레거시 address 문자열을 주소 입력 필드(addressPostcode/addressRoad)에 반영
     * addressRoad가 이미 있으면 건드리지 않음 (6곳 중복 코드의 공통 계약)
     * @param {Object} log - 시료 레코드
     */
    applyLegacyAddress(log) {
        if (log.addressRoad || !log.address) return;
        const { postcode, road } = window.SampleUtils.splitLegacyAddress(log.address);
        const postcodeEl = this.addressPostcode || document.getElementById('addressPostcode');
        const roadEl = this.addressRoad || document.getElementById('addressRoad');
        if (postcode && postcodeEl) postcodeEl.value = postcodeEl.value || postcode;
        if (roadEl) roadEl.value = road;
    }

    // ========================================
    // 동일 접수 그룹 멤버 조회 (water/pesticide 공유)
    //  - 신규: groupId 일치
    //  - 레거시: createdAt + name + phoneNumber + date 휴리스틱 매칭
    //  반환: receptionNumber 오름차순
    // ========================================
    getGroupMembers(log) {
        if (!log) return [];
        const matchByGroupId = log.groupId
            ? this.sampleLogs.filter(l => l.groupId && l.groupId === log.groupId)
            : [];
        let members = matchByGroupId;
        if (members.length === 0) {
            members = this.sampleLogs.filter(l =>
                l.createdAt && l.createdAt === log.createdAt &&
                (l.name || '') === (log.name || '') &&
                (l.phoneNumber || '') === (log.phoneNumber || '') &&
                (l.date || '') === (log.date || '')
            );
        }
        if (members.length === 0) members = [log];
        members.sort((a, b) => {
            const na = parseInt(a.receptionNumber, 10) || 0;
            const nb = parseInt(b.receptionNumber, 10) || 0;
            return na - nb;
        });
        return members;
    }

    // ========================================
    // 추상 메서드 (서브클래스에서 구현 필요)
    // ========================================

    /**
     * 필터를 적용한 렌더링 — 공통 4조건(성명/접수번호 범위/날짜 범위/완료 상태)
     * + 타입 고유 필터 훅(matchesTypeSpecificFilters)
     */
    filterAndRenderLogs() {
        const filtered = this.sampleLogs.filter(log =>
            this.matchesNameFilter(log) &&
            this.matchesReceptionFilter(log) &&
            this.matchesDateFilter(log) &&
            this.matchesCompletedFilter(log) &&
            this.matchesTypeSpecificFilters(log)
        );
        this.renderLogs(filtered);
        this.updateSearchButtonState();
    }

    /** 성명 검색 필터 */
    matchesNameFilter(log) {
        return !this.currentSearchFilter.name ||
            (log.name || '').toLowerCase().includes(this.currentSearchFilter.name);
    }

    /** 접수번호 범위 필터 */
    matchesReceptionFilter(log) {
        if (!this.currentSearchFilter.receptionFrom && !this.currentSearchFilter.receptionTo) return true;
        const logNum = this.extractReceptionNumber(log.receptionNumber || '');
        const fromNum = this.currentSearchFilter.receptionFrom ? parseInt(this.currentSearchFilter.receptionFrom, 10) : 0;
        const toNum = this.currentSearchFilter.receptionTo ? parseInt(this.currentSearchFilter.receptionTo, 10) : Infinity;
        if (fromNum && logNum < fromNum) return false;
        if (toNum !== Infinity && logNum > toNum) return false;
        return true;
    }

    /** 날짜 범위 필터 */
    matchesDateFilter(log) {
        if (!this.currentSearchFilter.dateFrom && !this.currentSearchFilter.dateTo) return true;
        const logDate = log.date;
        if (this.currentSearchFilter.dateFrom && logDate < this.currentSearchFilter.dateFrom) return false;
        if (this.currentSearchFilter.dateTo && logDate > this.currentSearchFilter.dateTo) return false;
        return true;
    }

    /** 완료 상태 필터 */
    matchesCompletedFilter(log) {
        if (this.currentSearchFilter.completed === 'completed') return log.isComplete === true;
        if (this.currentSearchFilter.completed === 'incomplete') return !log.isComplete;
        return true;
    }

    /** 타입 고유 필터 훅 — soil이 필지(lot)/목적(purpose) 조건으로 오버라이드 */
    matchesTypeSpecificFilters(log) {
        return true;
    }

    /**
     * 접수번호 문자열 끝의 숫자 추출 (필터 비교용)
     * @param {string} receptionNumber
     * @returns {number}
     */
    extractReceptionNumber(receptionNumber) {
        const match = (receptionNumber || '').match(/(\d+)$/);
        return match ? parseInt(match[1], 10) : 0;
    }

    /**
     * 검색 버튼 상태 갱신 — 활성 필터 존재 시 has-filter 표시
     * 검사할 필터 키 목록은 getFilterKeys() 훅으로 결정 (soil: lot/purpose 추가)
     */
    updateSearchButtonState() {
        const f = this.currentSearchFilter;
        const hasFilter = this.getFilterKeys().some(key => f[key]) ||
            (f.completed && f.completed !== 'incomplete');
        const openSearchModalBtn = document.getElementById('openSearchModalBtn');
        if (openSearchModalBtn) {
            if (hasFilter) {
                openSearchModalBtn.classList.add('has-filter');
                openSearchModalBtn.innerHTML = window.sanitizeHTML('🔍 검색 중');
            } else {
                openSearchModalBtn.classList.remove('has-filter');
                openSearchModalBtn.innerHTML = window.sanitizeHTML('🔍 검색');
            }
        }
    }

    /** 검색 버튼 상태 판정에 쓰는 필터 키 목록 훅 (completed는 별도 판정) */
    getFilterKeys() {
        return ['dateFrom', 'dateTo', 'name', 'receptionFrom', 'receptionTo'];
    }

    /**
     * 로그 렌더링 (테이블 그리기)
     * @abstract
     */
    renderLogs(logs) {
        // 서브클래스의 prepareDataForRender hook (soil/pesticide: flattenLogsForTable)
        const preparedData = this.prepareDataForRender(logs);

        if (this.pagination) {
            this.pagination.setData(preparedData);
        } else {
            // PaginationManager 없이 직접 렌더링 (폴백)
            if (this.tableBody) {
                this.tableBody.innerHTML = '';
                preparedData.forEach((item, index) => {
                    const row = this.buildTableRow(item, index);
                    if (row) this.tableBody.appendChild(row);
                });
            } else if (preparedData.length) {
                // ⚠️ 그릴 데이터가 있는데 그릴 곳이 없다 — 정상 상태가 아니다.
                //    예전에는 여기서 조용히 끝나 **행 0개인 목록**이 오류 없이 나왔고,
                //    E2E는 "버튼이 화면 밖"이라는 엉뚱한 사유로 실패해 원인을 감췄다.
                //    (수질·중금속 14건, SAMPL-2-36). 조용히 넘기지 않는다.
                //
                //    ⚠️ **인스턴스당 한 번만** 남긴다. 데이터 로드가 cacheElements()보다
                //       먼저 끝나는 초기화 경쟁은 곧 정상 복구되는데, 매 렌더마다 찍으면
                //       그 복구 가능한 경쟁이 로그를 덮어 진짜 신호를 묻는다 (독립 리뷰 지적).
                this._warnedNoTableBody = this._warnedNoTableBody || false;
                if (!this._warnedNoTableBody) {
                    this._warnedNoTableBody = true;
                    (window.logger?.warn || console.warn)(
                        `[${this.moduleKey}] renderLogs: tableBody가 없어 ${preparedData.length}건을 그리지 못했습니다 ` +
                        '— cacheElements()가 아직 실행되지 않았을 수 있습니다'
                    );
                }
            }
        }

        // 열 폭이 내용에 따라 달라지므로, 그린 뒤 고정 열 오프셋을 다시 잡는다
        // (SAMPL-1-171). 다음 프레임에 한 번만 돌아 연속 렌더에도 헛일하지 않는다.
        window.scheduleStickyColumns?.();
    }

    /**
     * 폼 제출 처리
     * @abstract
     */
    submitForm() {
        throw new Error('submitForm must be implemented by subclass');
    }

    /**
     * 폼 공통 입력 필드 수집 (4타입 FormData 공유) — submitForm/updateSample의 commonData 리터럴 중복 흡수
     * 반환: 10개 교집합(date/name/phoneNumber/주소4/purpose/receptionMethod/note) + 법인3(조건부).
     * createdAt/updatedAt/isComplete/타입고유필드는 호출부 책임(신규/수정 정책이 다름).
     * soil은 applicantType 요소가 없으므로 법인3 자동 스킵.
     * @param {FormData} formData
     * @returns {Object}
     */
    collectCommonFormData(formData) {
        const data = {
            date: formData.get('date'),
            name: formData.get('name'),
            phoneNumber: formData.get('phoneNumber'),
            address: formData.get('address'),
            addressPostcode: formData.get('addressPostcode'),
            addressRoad: formData.get('addressRoad'),
            addressDetail: formData.get('addressDetail'),
            purpose: formData.get('purpose'),
            receptionMethod: formData.get('receptionMethod'),
            note: formData.get('note')
        };
        // 법인/개인 구분 — applicantType 요소가 있는 타입만 (soil 자동 스킵)
        if (this.applicantTypeSelect || document.getElementById('applicantType')) {
            const applicantType = formData.get('applicantType') || '개인';
            data.applicantType = applicantType;
            data.birthDate = applicantType === '개인' ? formData.get('birthDate') : '';
            data.corpNumber = applicantType === '법인' ? formData.get('corpNumber') : '';
        }
        return data;
    }

    /**
     * 저장 직전에 그룹(한 번 제출로 저장되는 레코드 전체)에 농가 ID를 붙인다 (SAMPL-1-190).
     * 반환 배열을 저장해야 한다. 마스터를 먼저 쓰므로 되돌릴 수 있는 확인(confirm) 뒤에 부른다.
     * @param {Array} newLogs - 저장할 레코드
     * @param {Array} [oldLogs] - 수정 전 레코드(신규면 생략)
     * @returns {Array}
     */
    linkFarmerRecords(newLogs, oldLogs = []) {
        const FFL = window.FarmerFormLink;
        if (!FFL) {
            (window.logger?.warn || console.warn)('[FarmerFormLink] 모듈이 없어 농가 연결을 건너뜀', { reason: 'module-missing' });
            return newLogs;
        }
        const out = FFL.prepareForSave(newLogs, oldLogs, {
            sampleType: this.sampleType,
            year: parseInt(this.selectedYear, 10),
            now: this.farmerClock()
        });
        if (out.notice) this.showToast(out.notice, 'warning');
        return out.records;
    }

    /**
     * 후보 선택이 있는 농가 연결의 준비 단계 (SAMPL-1-193 §1.2). 마스터·시료를 쓰지 않는다.
     * 취소면 null. 아니면 Prepared — await 직후 곧바로 commitFarmerSave로 넘긴다(사이에 await 금지).
     * @param {Array} newLogs @param {Array} [oldLogs]
     */
    async linkFarmerRecordsInteractive(newLogs, oldLogs = []) {
        const FFL = window.FarmerFormLink;
        if (!FFL || typeof FFL.prepareInteractive !== 'function') {
            (window.logger?.warn || console.warn)('[FarmerFormLink] 모듈이 없어 농가 연결을 건너뜀', { reason: 'module-missing' });
            return BaseSampleManager.passThroughPrepared(newLogs);
        }
        return FFL.prepareInteractive(newLogs, oldLogs, {
            sampleType: this.sampleType,
            year: parseInt(this.selectedYear, 10),
            now: this.farmerClock(),
            returnFocus: { focus: () => this.requestSubmitFocus() }
        });
    }

    /** 연결 서비스가 없을 때 — 원래 레코드를 그대로 저장하는 Prepared(§3 연결 서비스 실패) */
    static passThroughPrepared(newLogs) {
        let used = false;
        return {
            commit(hooks) {
                if (used) throw new Error('이미 commit한 Prepared입니다');
                used = true;
                const v = hooks.validate();
                if (!v || v.ok !== true) return { aborted: (v && v.reason) || 'invalid' };
                const applied = hooks.apply(newLogs);
                return {
                    result: { records: newLogs, status: 'error', reason: 'module-missing',
                        notice: { message: BaseSampleManager.FARMER_LINK_FAILED_NOTICE, type: 'warning' } },
                    masterReceipt: { newFarmer: false, aliasAdded: false, aliasFailed: false },
                    localSaved: !!(applied && applied.localSaved === true),
                    localQuota: !!(applied && applied.quota === true)
                };
            }
        };
    }

    /**
     * 제출 시 대상 스냅샷(§1.6). await 전에 잡는다.
     * @param {'new' | 'edit' | 'group-edit'} mode @param {Array} [oldMembers] @param {string|null} [editId] @param {string|null} [groupId]
     */
    captureSaveSnapshot(mode, oldMembers = [], editId = null, groupId = null) {
        const memberPrints = {};
        for (const m of oldMembers) memberPrints[String(m.id)] = window.YearBucketMerge.content(m);
        const memberIds = oldMembers.map(m => String(m.id)).sort();
        return {
            year: String(this.selectedYear), mode,
            editId: editId === null || editId === undefined ? null : String(editId),
            groupId: groupId || null,
            memberIds,
            memberPrints,
            storedPrints: this.guardStoredTargets && mode !== 'new' ? this.storedTargetPrints(memberIds, groupId || null) : null
        };
    }

    /**
     * 저장소(localStorage)에 있는 대상 레코드의 지문. 다른 창은 메모리 목록에 보이지 않는다 —
     * 그 창이 기다리는 동안 같은 접수를 저장했는지는 저장소로만 안다. 못 읽으면 null(검사하지 않는다).
     * @param {Array<string>} ids @param {string|null} groupId
     */
    storedTargetPrints(ids, groupId) {
        try {
            const list = JSON.parse(localStorage.getItem(this.getStorageKey(this.selectedYear)) || '[]');
            if (!Array.isArray(list)) return null;
            const byId = new Map(list.filter(Boolean).map(l => [String(l.id), l]));
            // 키 순서·동기화 꼬리표만 다른 사본(다른 창이 클라우드에서 다시 쓴 것)은 바뀐 것이 아니다
            const prints = Object.fromEntries([...ids].sort().map(id => [id, byId.has(id) ? window.YearBucketMerge.content(byId.get(id)) : null]));
            const group = groupId ? list.filter(l => l && l.groupId === groupId).map(l => String(l.id)).sort() : [];
            return { prints, group };
        } catch {
            return null;
        }
    }

    /**
     * 모달 대기 뒤 대상 재검증(§1.6). 쓰기 전에 commit 안에서 부른다.
     * @returns {{ ok: true } | { ok: false, reason: string }}
     */
    validateSnapshot(snap) {
        if (String(this.selectedYear) !== snap.year) return { ok: false, reason: 'year-changed' };
        if (snap.mode === 'new') return { ok: true };
        if (snap.memberIds.some(id => this._staleTargetIds?.has(id))) return { ok: false, reason: 'stale-window' };
        const byId = new Map(this.sampleLogs.map(l => [String(l.id), l]));
        if (snap.editId && !byId.has(snap.editId)) return { ok: false, reason: 'target-missing' };
        for (const id of snap.memberIds) {
            const cur = byId.get(id);
            if (!cur || window.YearBucketMerge.content(cur) !== snap.memberPrints[id]) return { ok: false, reason: 'target-changed' };
        }
        // 폼을 연 뒤 대상이 바뀌었다(다른 창 수정을 병합해 들였거나 다시 읽음) — 폼의 옛 값으로 그 수정을 되돌리게 된다
        const origin = this._editOrigin;
        if (origin && origin.year === snap.year && this.isEditing()) {
            for (const id of snap.memberIds) {
                const p = origin.prints.get(id);
                if (p !== undefined && window.YearBucketMerge.content(byId.get(id)) !== p) return { ok: false, reason: 'changed-since-open' };
            }
        }
        // 1행 그룹도 대기 중 같은 groupId 멤버가 늘 수 있다 — 모드가 아니라 groupId로 집합을 본다
        if (snap.groupId) {
            const now = this.sampleLogs.filter(l => l.groupId === snap.groupId).map(l => String(l.id)).sort();
            if (JSON.stringify(now) !== JSON.stringify(snap.memberIds)) return { ok: false, reason: 'target-changed' };
        }
        if (snap.storedPrints) {
            const now = this.storedTargetPrints(snap.memberIds, snap.groupId);
            if (now && JSON.stringify(now) !== JSON.stringify(snap.storedPrints)) return this.markStaleTargets(snap.memberIds);
        }
        return { ok: true };
    }

    /**
     * 다른 창이 먼저 저장한 대상 — 이 창의 메모리는 그 전 것이라, 다시 저장해도 같은 옛 값으로 덮는다.
     * 다시 읽을 때까지(loadYearData) 그 대상의 저장을 막는다.
     * @param {Array<string>} ids @returns {{ ok: false, reason: string }}
     */
    markStaleTargets(ids) {
        if (!this._staleTargetIds) this._staleTargetIds = new Set();
        ids.forEach(id => this._staleTargetIds.add(String(id)));
        return { ok: false, reason: 'stale-window' };
    }

    /**
     * 동기 구간에서 [재검증 → 확정 → 적용(ID 기준) → 로컬 저장]을 끝낸다(§1.2·§1.7).
     * 로컬 저장이 실패하면 메모리 목록을 적용 전으로 되돌린다. 안내는 한 번만 띄운다.
     * @param {any} prepared @param {any} snap @param {(records: Array) => void} applyRecords 목록에 반영(동기)
     * @param {Array<string>} [removedIds] 클라우드에서 지울 id
     * @param {(() => { ok: true } | { ok: false, reason: string, message?: string }) | null} [extraValidate] 타입별 재검사(토양 번호 §1.6.1)
     * @returns {boolean} 저장됐는가
     */
    commitFarmerSave(prepared, snap, applyRecords, removedIds = [], extraValidate = null) {
        /** @type {string | null} */ let abortMessage = null;
        /** @type {Array} */ let applied = [];
        const out = prepared.commit({
            validate: () => {
                const v = this.validateSnapshot(snap);
                if (!v.ok || !extraValidate) return v;
                const x = extraValidate();
                if (!x.ok) abortMessage = x.message || null;
                return x;
            },
            apply: (records) => {
                applied = records;
                const before = this.sampleLogs.slice();
                let ok = false;
                let quota = false;
                try {
                    applyRecords(records);
                    ok = this.saveLogsLocal() === true;
                    quota = !ok && this._saveFailure === 'quota'; // 그 밖의 false 는 다른 창과의 충돌·연도 전환 중이다
                } catch (e) {
                    this._saveFailure = 'error';
                    (window.logger?.error || console.error)('[FarmerFormLink] 시료 로컬 저장 실패', { error: e?.name });
                }
                if (!ok) {
                    this.sampleLogs = before;
                    return { localSaved: false, quota };
                }
                return { localSaved: true };
            }
        });
        if (out.aborted) {
            if (out.aborted === 'target-missing') this.notifyEditTargetMissing('submitForm', { reason: 'target-missing' });
            else if (abortMessage) this.showToast(abortMessage, 'warning');
            else this.showToast(BaseSampleManager.SNAPSHOT_ABORT_MESSAGES[out.aborted]
                || BaseSampleManager.SNAPSHOT_ABORT_MESSAGES['target-changed'], 'error');
            return false;
        }
        if (!out.localSaved && this._saveFailure === 'year-mismatch') {
            this.showToast(BaseSampleManager.YEAR_LOADING_MESSAGE, 'warning');
            return false;
        }
        if (!out.localSaved && this._saveFailure === 'conflict') {
            // 농가 목록은 apply 전에 이미 기록됐다 — 그 사실도 함께 알린다(용량 초과 안내와 같다)
            const alias = out.masterReceipt?.aliasAdded ? ' 고른 농가에는 새 번호만 기록됐습니다.' : '';
            this.showToast(this.bucketConflictMessage() + alias, 'error');
            this.reloadAfterConflict();
            return false;
        }
        if (!out.localSaved) {
            const msg = window.FarmerFormLink?.saveFailureNotice?.(out.masterReceipt, out.localQuota === true)
                || (out.localQuota === true
                    ? '저장 공간이 부족해 접수를 저장하지 못했습니다. 공간을 정리한 뒤 다시 저장해 주세요.'
                    : '접수를 저장하지 못했습니다. 저장소 접근 상태를 확인한 뒤 다시 시도해 주세요.');
            this.showToast(msg, 'error');
            return false;
        }
        try {
            this.afterLocalSave();
        } catch (e) {
            // 저장 후 훅 실패는 시료 저장 실패가 아니다(§1.7)
            (window.logger?.warn || console.warn)('[FarmerFormLink] 저장 후 처리 실패', { error: e?.name });
        }
        this.syncCommittedRecords(applied, removedIds);
        this.notifyBucketMerge();
        const n = out.result?.notice;
        if (n) this.showToast(n.message, n.type);
        return true;
    }

    /**
     * 비동기 제출의 중복 방지 — 가드는 이 메서드 하나가 소유한다(§4.1). 모든 종료 경로에서 푼다.
     * @param {() => Promise<any>} run
     */
    async runGuardedSubmit(run) {
        if (this._submitting) {
            this.log('제출이 이미 진행 중 — 무시');
            return;
        }
        // 날짜칸의 잘못된 글자는 FormData 로 그대로 나간다 — 제출 버튼이 native 검증을 거치지 않는 타입(heavy-metal)도 여기서 막는다 (SAMPL-1-194)
        if (window.DateField && !window.DateField.reportInvalid(this.form)) return;
        if (!this.confirmReceptionYear()) return; // 취소하면 저장도 입력 변경도 없다
        this._submitting = true;
        this.setSubmitBusy(true);
        try {
            return await run();
        } finally {
            this._submitting = false;
            this.setSubmitBusy(false);
            if (this._focusAfterSubmit) {
                this._focusAfterSubmit = false;
                this.navSubmitBtn?.focus?.();
            }
        }
    }

    /**
     * 접수일자의 해가 저장될 대장의 해나 오늘의 해와 다르면 묻는다. 새 접수와, 접수일자를 바꾼 수정에만 건다 (SAMPL-1-225)
     * 5개 화면의 접수·수정 저장이 모두 runGuardedSubmit 을 지나므로 여기 한 곳에서 처리한다.
     * @returns {boolean} 계속 저장할지
     */
    confirmReceptionYear() {
        const date = this.receptionDateToSave();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return true; // 잘못된 날짜는 각 화면의 검증이 안내한다
        if (this.isEditUnchangedForYear(date)) return true;
        const year = date.slice(0, 4);
        const ledger = String(this.selectedYear);
        const thisYear = String(this.getCurrentYear());
        if (year === ledger && year === thisYear) return true;
        const lines = [];
        if (year !== ledger) lines.push(`접수일자 ${date}의 해(${year}년)가 지금 열린 ${ledger}년 대장과 다릅니다.`);
        else lines.push(`접수일자 ${date}가 올해(${thisYear}년)가 아닙니다.`);
        lines.push(`이대로 저장하면 ${ledger}년 대장에 ${ledger}년 접수번호로 들어갑니다.`);
        lines.push('그대로 저장하시겠습니까? 취소하면 입력한 내용은 그대로 남습니다.');
        return confirm(lines.join('\n'));
    }

    /** 이번 저장이 레코드에 실제로 적을 접수일자 — 빈 칸을 보정하는 화면(heavy-metal)은 보정한 값을 돌려준다 */
    receptionDateToSave() {
        return this.dateInput?.value ?? document.getElementById('date')?.value ?? '';
    }

    /** 이번 저장이 쓰게 될 레코드 수 — 수정에서 이보다 원래 건수가 적으면 새 레코드가 생긴다. 그룹을 늘리는 화면이 덮어쓴다 */
    plannedRecordCount() {
        return 1;
    }

    /**
     * 수정 중이고, 저장될 모든 레코드의 날짜가 원래와 같고 새 레코드가 생기지 않을 때만 true.
     * 한 건만 보면 그룹 일부가 다른 날짜로 바뀌거나 늘어난 행이 새로 생기는 것을 놓친다
     */
    isEditUnchangedForYear(date) {
        const origin = this._editOrigin;
        if (!this.isEditing() || !origin?.dates?.length) return false;
        return origin.dates.every(d => d === date) && this.plannedRecordCount() <= origin.dates.length;
    }

    /** 후보 화면이 닫히며 돌려줄 포커스 — 가드 중엔 버튼이 disabled라 해제 뒤로 미룬다 */
    requestSubmitFocus() {
        if (this._submitting) this._focusAfterSubmit = true;
        else this.navSubmitBtn?.focus?.();
    }

    /** @param {boolean} busy */
    setSubmitBusy(busy) {
        const buttons = [this.navSubmitBtn, ...(this.form?.querySelectorAll?.('button[type="submit"]') || [])];
        for (const b of buttons) if (b) b.disabled = busy;
    }

    /** 농가 마스터 createdAt 시계 — 시험에서 바꾼다 */
    farmerClock() {
        return Date.now();
    }

    /**
     * 레코드 저장 + 클라우드 동기화 전략 훅 (submitForm 공유)
     * 기본: saveLogs()가 전체 batchSave를 수행(water/compost/heavy-metal).
     * 축소된 그룹 멤버(removedIds)는 개별 delete로 정리(water updateSample/pesticide 그룹수정 패턴 흡수).
     * soil은 saveLogs가 로컬 전용이므로 firebaseSaveRecords/firebaseDeleteRecords로 오버라이드.
     * @param {Array} newLogs - 신규/갱신 레코드 (기본 구현에서는 saveLogs가 batch 처리하므로 미사용)
     * @param {Array<string>} removedIds - 삭제할 레코드 ID
     * @returns {boolean} 로컬에 저장됐는가
     */
    persistRecords(newLogs = [], removedIds = []) {
        if (!this.saveLogs()) return false;
        this.deleteCloudRecords(removedIds);
        return true;
    }

    /**
     * commitFarmerSave 로컬 저장 성공 뒤 클라우드 반영. 기본은 afterLocalSave의 batchSave가 쓰기를 맡으므로 삭제만.
     * @param {Array} records @param {Array<string>} removedIds
     */
    syncCommittedRecords(records, removedIds = []) {
        this.deleteCloudRecords(removedIds);
    }

    /** @param {Array<string>} removedIds */
    deleteCloudRecords(removedIds = []) {
        if (removedIds.length && window.firestoreDb?.isEnabled?.()) {
            const year = parseInt(this.selectedYear, 10);
            removedIds.forEach(id => window.firestoreDb.delete(this.moduleKey, year, String(id))
                .catch(err => {
                    (window.logger?.error || console.error)('Firestore 그룹 멤버 삭제 실패:', err);
                    this._handleCloudSyncFailure?.();
                }));
        }
    }

    /**
     * 라벨 인쇄 페이지로 선택 레코드 전달 (5타입 공유)
     * label-print 페이지는 [{name, address, postalCode}] 배열만 수용한다.
     * 주소 매핑 2변형(분리필드 vs address 재파싱)은 getLabelAddressParts 훅으로 흡수.
     * @param {Array} logs - 라벨로 인쇄할 레코드 배열
     */
    openLabelPrintWithData(logs) {
        const labelData = (logs || []).map(log => {
            const { address, postalCode } = this.getLabelAddressParts(log);
            return { name: log.name || '', address: address, postalCode: postalCode };
        });

        // 중복 제거 (주소 기준)
        const uniqueMap = new Map();
        labelData.forEach(item => {
            const key = `${item.address}|${item.postalCode}`;
            if (!uniqueMap.has(key)) uniqueMap.set(key, item);
        });
        const uniqueLabelData = Array.from(uniqueMap.values());

        const duplicateCount = labelData.length - uniqueLabelData.length;
        if (duplicateCount > 0) {
            this.showToast(`주소 중복 ${duplicateCount}건 제거됨 (총 ${uniqueLabelData.length}건)`, 'info');
        }

        localStorage.setItem('labelPrintData', JSON.stringify(uniqueLabelData));
        window.location.href = '../label-print/index.html';
    }

    /**
     * 라벨용 주소/우편번호 추출 훅 — 기본: 분리 필드(addressRoad/addressDetail/addressPostcode) 사용
     * (water/compost/heavy-metal 패턴). soil/pesticide는 address 재파싱으로 오버라이드.
     * @param {Object} log
     * @returns {{address: string, postalCode: string}}
     */
    getLabelAddressParts(log) {
        const addressParts = [];
        if (log.addressRoad) addressParts.push(log.addressRoad);
        if (log.addressDetail) addressParts.push(log.addressDetail);
        return { address: addressParts.join(' '), postalCode: log.addressPostcode || '' };
    }

    /**
     * 편집(단건 또는 그룹) 진행 중인지 (SAMPL-1-147)
     * @returns {boolean}
     */
    isEditing() {
        return !!(this.editingId || (this.editingGroupIds && this.editingGroupIds.length));
    }

    /**
     * 편집/저장 대상 레코드를 찾지 못했을 때의 공통 안내 + 진단 로그 (SAMPL-1-147)
     * 조용한 실패(무반응)나 가짜 성공 대신, 사용자에게 원인과 복구 경로를 알린다.
     * @param {string} context - 호출 지점 (editSample/updateSample 등)
     * @param {Object} [detail] - 추가 진단 정보
     * @param {string} [message] - 안내 문구 (분석결과 경로는 ANALYSIS_TARGET_MISSING_MESSAGE 사용)
     */
    notifyEditTargetMissing(context, detail = {}, message = BaseSampleManager.EDIT_TARGET_MISSING_MESSAGE) {
        // `|| 기본값` 정규화: 호출부가 상수 참조를 잘못 평가해 빈 값을 넘기더라도
        // "조용한 실패를 없애는 가드"가 빈 토스트로 다시 조용해지지 않게 한다.
        this.showToast(message || BaseSampleManager.EDIT_TARGET_MISSING_MESSAGE, 'error');
        // warn이 아니라 error — logger.warn은 레벨 게이트에 걸리고 errorReports에도 남지 않아
        // 패키징된 앱에서 사후 원인 특정이 불가능하다 (logger.js:110-135)
        (window.logger?.error || console.error)(`[${this.moduleKey}] ${context}: 대상 레코드 조회 실패`, {
            editingId: this.editingId,
            selectedYear: this.selectedYear,
            logCount: this.sampleLogs?.length ?? 0,
            ...detail
        });
    }

    /**
     * 샘플 편집 — Template Method
     * find → 편집상태 세팅 → 공통 필드 → 타입 고유 필드(훅) → 편집모드 UI
     * @param {string} id
     */
    editSample(id) {
        id = this.idForEdit(id);
        if (id === null) return;
        const log = this.findLog(id);
        if (!log) {
            this.notifyEditTargetMissing('editSample', { requestedId: id });
            return;
        }
        this.editingId = log.id;
        this.editingGroupIds = [];
        this.populateCommonFields(log);
        this.populateTypeSpecificFields(log);
        this.enterEditModeUI();
    }

    /**
     * 편집 폼 공통 필드 채우기 (5타입 공유)
     * 접수번호/날짜/성명/전화/주소4종(+레거시파싱)/법인토글/수령방법/비고
     * 그룹 편집의 접수번호 합치기 등은 populateTypeSpecificFields에서 덮어씀
     * @param {Object} log
     */
    populateCommonFields(log) {
        // heavy-metal처럼 this 캐시가 없는 타입은 getElementById로 폴백
        const recEl = this.receptionNumberInput || document.getElementById('receptionNumber');
        const dateEl = this.dateInput || document.getElementById('date');
        if (recEl) recEl.value = log.receptionNumber || '';
        if (dateEl) dateEl.value = log.date || '';

        const nameEl = document.getElementById('name');
        const phoneEl = document.getElementById('phoneNumber');
        if (nameEl) nameEl.value = log.name || '';
        if (phoneEl) phoneEl.value = log.phoneNumber || '';

        const postcodeEl = this.addressPostcode || document.getElementById('addressPostcode');
        const roadEl = this.addressRoad || document.getElementById('addressRoad');
        const detailEl = this.addressDetail || document.getElementById('addressDetail');
        const hiddenEl = this.addressHidden || document.getElementById('address');
        if (postcodeEl) postcodeEl.value = log.addressPostcode || '';
        if (roadEl) roadEl.value = log.addressRoad || '';
        if (detailEl) detailEl.value = log.addressDetail || '';
        if (hiddenEl) hiddenEl.value = log.address || '';
        this.applyLegacyAddress(log);

        this.populateApplicantType(log);
        this.populateReceptionMethod(log);

        const noteEl = document.getElementById('note');
        if (noteEl) noteEl.value = log.note || '';
    }

    /**
     * 법인/개인 신청자 구분 토글 — water/compost/heavy-metal/pesticide 공유
     * soil은 applicantType 요소가 없으므로 스킵
     * @param {Object} log
     */
    populateApplicantType(log) {
        const select = this.applicantTypeSelect || document.getElementById('applicantType');
        if (!select) return;
        const applicantType = log.applicantType || '개인';
        select.value = applicantType;
        const birthDateField = this.birthDateField || document.getElementById('birthDateField');
        const corpNumberField = this.corpNumberField || document.getElementById('corpNumberField');
        const birthDateInput = this.birthDateInput || document.getElementById('birthDate');
        const corpNumberInput = this.corpNumberInput || document.getElementById('corpNumber');
        const isCorp = applicantType === '법인';
        if (birthDateField) birthDateField.classList.toggle('hidden', isCorp);
        if (corpNumberField) corpNumberField.classList.toggle('hidden', !isCorp);
        if (isCorp) {
            if (corpNumberInput) corpNumberInput.value = log.corpNumber || '';
            if (birthDateInput) birthDateInput.value = '';
        } else {
            if (birthDateInput) birthDateInput.value = log.birthDate || '';
            if (corpNumberInput) corpNumberInput.value = '';
        }
    }

    /**
     * 수령(통보)방법 버튼 active 토글 + hidden input 값 설정
     * @param {Object} log
     */
    populateReceptionMethod(log) {
        const btns = this.receptionMethodBtns || document.querySelectorAll('.reception-method-btn');
        if (btns) btns.forEach(btn => btn.classList.toggle('active', btn.dataset.method === log.receptionMethod));
        const input = this.receptionMethodInput || document.getElementById('receptionMethod');
        if (input) input.value = log.receptionMethod || '';
    }

    /**
     * 타입 고유 편집 필드 채우기 훅 (기본 no-op)
     * @param {Object} log
     */
    populateTypeSpecificFields(log) {}

    /**
     * 편집 모드 UI 진입: navSubmitBtn '수정 완료' 표시 + 폼 뷰 전환
     */
    enterEditModeUI() {
        this.rememberEditOrigin();
        const navSubmitBtn = this.navSubmitBtn || document.getElementById('navSubmitBtn');
        if (navSubmitBtn) {
            navSubmitBtn.title = '수정 완료';
            navSubmitBtn.classList.add('btn-edit-mode');
        }
        this.switchToEditFormView();
    }

    /** 수정 폼을 연 때의 대상 내용 — 제출 때 그 사이 바뀌었는지 본다(validateSnapshot) */
    rememberEditOrigin() {
        const ids = this.editingGroupIds?.length ? this.editingGroupIds.map(String) : (this.editingId ? [String(this.editingId)] : []);
        const byId = new Map(this.sampleLogs.map(l => [String(l.id), l]));
        const prints = new Map();
        for (const id of ids) if (byId.has(id)) prints.set(id, window.YearBucketMerge.content(byId.get(id)));
        const dates = [...byId.entries()].filter(([id]) => prints.has(id)).map(([, l]) => l.date);
        this._editOrigin = { year: String(this.selectedYear), prints, dates };
    }

    /**
     * 편집 시 폼 뷰 전환 훅 — 기본: switchView('form') + 안내 토스트
     * (soil/pesticide는 직접 DOM 토글 + scrollIntoView로 오버라이드)
     */
    switchToEditFormView() {
        this.switchView('form');
        this.showToast('수정 모드입니다. 변경 후 등록 버튼을 클릭하세요.', 'warning');
    }

    /**
     * 폼 초기화 — Template Method
     * form.reset() → yearSelect 복원 → 편집상태 해제 → navSubmitBtn 복원
     * → 날짜(오늘/보존) → 접수번호 재생성 → onAfterFormReset() 훅
     */
    resetForm() {
        // 날짜 보존 정책(water/compost): form.reset() 전에 현재 값을 저장
        const dateEl = this.dateInput || document.getElementById('date');
        const savedDate = (this.shouldPreserveDateOnReset() && dateEl) ? dateEl.value : null;

        if (this.form) this.form.reset();
        // yearSelect 복원: form.reset()이 yearSelect를 첫 옵션으로 되돌리므로 복원
        const yearSelect = document.getElementById('yearSelect');
        if (yearSelect && this.selectedYear) yearSelect.value = this.selectedYear;

        // 편집 상태 해제
        this.editingId = null;
        this.editingGroupIds = [];
        this._editOrigin = null;

        // navSubmitBtn 복원
        const navSubmitBtn = this.navSubmitBtn || document.getElementById('navSubmitBtn');
        if (navSubmitBtn) {
            navSubmitBtn.title = '접수 등록';
            navSubmitBtn.classList.remove('btn-edit-mode');
        }

        // 날짜: 보존값이 있으면 복원, 없으면 오늘
        if (dateEl) {
            if (savedDate) dateEl.value = savedDate;
            else dateEl.value = BaseSampleManager.today();
        }

        // 접수번호 재생성
        const recEl = this.receptionNumberInput || document.getElementById('receptionNumber');
        if (recEl) recEl.value = this.generateNextReceptionNumber();

        this.onAfterFormReset();
    }

    /** 리셋 시 접수일자 보존 여부 훅 (water/compost: true → 현재 날짜 유지) */
    shouldPreserveDateOnReset() {
        return false;
    }

    /** 리셋 후 타입 고유 초기화 훅 (기본 no-op) */
    onAfterFormReset() {}

    /**
     * 테이블 행 빌드 (PaginationManager에서 호출)
     * @abstract
     * @param {Object} item - 데이터 항목
     * @param {number} index - 인덱스
     * @returns {HTMLElement} tr 요소
     */
    buildTableRow(item, index) {
        // 서브클래스에서 구현 필요
        // PaginationManager 미사용 시에는 구현하지 않아도 됨
        return null;
    }

    /**
     * 렌더 전 데이터 가공 — 기본: 접수번호 숫자 오름차순 정렬
     * (soil/pesticide는 flattenLogsForTable 오버라이드 유지)
     * @param {Array} logs - 원본 데이터
     * @returns {Array} 가공된 데이터
     */
    prepareDataForRender(logs) {
        return [...logs].sort((a, b) =>
            (parseInt(a.receptionNumber, 10) || 0) - (parseInt(b.receptionNumber, 10) || 0));
    }

    /**
     * 추가 마이그레이션 함수 목록 (pesticide: migrateProducerAddress 등)
     * @returns {Array<Function>} 마이그레이션 함수 배열
     */
    getAdditionalMigrations() {
        return [];
    }

    /**
     * 레거시 완료 필드 마이그레이션: completed/isCompleted → isComplete 통합
     * (구 Base의 completed 체계는 5개 타입 전부가 폐기 — isComplete가 현행)
     * @param {Array} logs - 데이터
     * @returns {Array} 마이그레이션된 데이터
     */
    migrateCompletedField(logs) {
        if (!Array.isArray(logs)) return logs;
        return logs.map(log => {
            const migrated = { ...log };
            if (migrated.isComplete === undefined) {
                // 원본 5벌의 truthy OR-체인 보존: 레거시 두 필드가 충돌 공존하는 엣지에서도 어느 쪽이든 truthy면 완료
                migrated.isComplete = !!(migrated.completed || migrated.isCompleted);
            }
            delete migrated.completed;
            delete migrated.isCompleted;
            return migrated;
        });
    }

    /**
     * hash 기반 뷰 전환
     */
    handleHashChange() {
        const hash = window.location.hash.replace('#', '');
        if (hash) {
            this.switchView(hash);
        }
    }

    /**
     * 타입별 추가 이벤트 설정 (서브클래스에서 override)
     */
    setupTypeSpecificEvents() {
        // 서브클래스에서 오버라이드
    }

    /**
     * 페이지 변경 시 콜백 (서브클래스에서 override)
     */
    onPageChange(page, pageData) {
        // 서브클래스에서 오버라이드 가능
    }

    /**
     * 데이터 로드 후처리 hook
     */
    onAfterLoad(data, year) {
        return data;
    }

    // ========================================
    // Hook 메서드 (선택적 오버라이드)
    // ========================================

    /**
     * 뷰 초기화 시 호출
     */
    initViews() {
        // 서브클래스에서 오버라이드 가능
    }

    /**
     * 페이지네이션 초기화
     */
    initPagination() {
        if (!window.PaginationManager) return;

        this.pagination = new window.PaginationManager({
            storageKey: `${this.moduleKey}ItemsPerPage`,
            defaultItemsPerPage: 100,
            onPageChange: (page, pageData) => {
                this.onPageChange(page, pageData);
            },
            renderRow: (item, index) => {
                return this.buildTableRow(item, index);
            }
        });

        // ⚠️ 여기서 tableBody가 없으면 페이지네이션은 **그릴 곳 없이** 만들어지고,
        //    이후 렌더는 폴백 경고에도 걸리지 않는다(pagination이 있으므로) — 진단이
        //    한쪽만 되는 사각지대다 (독립 리뷰 지적). 그 자리에서 알린다.
        if (!this.tableBody) {
            (window.logger?.warn || console.warn)(
                `[${this.moduleKey}] initPagination: tableBody가 없는 채로 페이지네이션을 만들었습니다 ` +
                '— cacheElements()가 먼저 실행돼야 합니다'
            );
        }

        this.pagination.setTableElements(
            this.tableBody,
            this.emptyState
        );
    }

    /**
     * 연도 변경 시 호출
     */
    onYearChange(newYear) {
        // 서브클래스에서 오버라이드 가능
    }

    /**
     * 데이터 저장 전 처리
     */
    onBeforeSave(data) {
        return data;
    }

    /**
     * 데이터 저장 후 처리
     */
    onAfterSave(data) {
        // 서브클래스에서 오버라이드 가능
    }

    // ========================================
    // 정적 유틸리티 메서드
    // ========================================

    /**
     * 등록 결과 테이블 빌드 (DOM 직접 조작으로 XSS 방지)
     * @param {HTMLElement} tableBody - tbody 요소
     * @param {Array<{label: string, value: string, isMultiline?: boolean}>} rows - 테이블 행 데이터
     */
    static buildResultTable(tableBody, rows) {
        if (!tableBody) return;

        tableBody.innerHTML = '';

        rows.forEach(({ label, value, isMultiline }) => {
            const tr = document.createElement('tr');
            const th = document.createElement('th');
            const td = document.createElement('td');

            th.textContent = label;

            if (isMultiline && value && value !== '-') {
                // 줄바꿈을 <br>로 변환 (의뢰물품명 등)
                const div = document.createElement('div');
                div.className = 'request-content';
                String(value).split('\n').forEach((line, idx, arr) => {
                    div.appendChild(document.createTextNode(line));
                    if (idx < arr.length - 1) {
                        div.appendChild(document.createElement('br'));
                    }
                });
                td.appendChild(div);
            } else {
                td.textContent = value || '-';
            }

            tr.appendChild(th);
            tr.appendChild(td);
            tableBody.appendChild(tr);
        });
    }
}

// 전역으로 내보내기 (Vite 번들 환경에서도 window에 노출)
window.BaseSampleManager = BaseSampleManager;