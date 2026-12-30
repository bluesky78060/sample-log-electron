/**
 * @fileoverview 토양 시료 전용 스크립트
 * SoilSampleManager - BaseSampleManager 상속
 */

// ========================================
// 상수 및 설정
// ========================================

/** @type {string} */
const SAMPLE_TYPE = '토양';

/** @type {string} */
const STORAGE_KEY = 'soilSampleLogs';

/** @type {string} */
const AUTO_SAVE_FILE = 'soil-autosave.json';

// ========================================
// 경지구분 1차 (landClass1)
// ========================================

/**
 * 경지구분 1차 값 목록 (단일 소스 — 폼/탭 option은 이 배열로 JS 동적 생성)
 * @type {string[]}
 */
const LAND_CLASS1_OPTIONS = ['개량제', '전략', '직불', '자체', '기타', '친환경', '유기농', '무농약', 'GAP', '농가의뢰', '대표필지', '공익직불제'];
// SAMPL-1-89: 공익직불제 기준년도(이행점검명) 선택지 (임시값, 추후 교체 가능)
const GONGIK_BASE_YEAR_OPTIONS = ['2024토양화학성분 기준', '2025토양화학성분 기준', '2026토양화학성분 기준', '2027토양화학성분 기준'];

/** @type {string} 기본 경지구분 1차 */
const LAND_CLASS1_DEFAULT = '농가의뢰';

/**
 * 통계용 라벨·색상 매핑. LAND_CLASS1_OPTIONS 변경 시 함께 갱신할 것.
 * 매핑 외 값은 category-other 폴백.
 */
const LAND_CLASS1_STATS_MAPPING = {
    '농가의뢰': { label: '🧑‍🌾 농가의뢰', class: 'purpose-general' },
    '공익직불제': { label: '🏛️ 공익직불제', class: 'purpose-gap' },
    '대표필지': { label: '📍 대표필지', class: 'category-facility' },
    '개량제': { label: '🧪 개량제', class: 'category-fill' },
    '전략': { label: '🎯 전략', class: 'category-fruit' },
    '직불': { label: '💰 직불', class: 'purpose-lowcarbon' },
    '자체': { label: '🏢 자체', class: 'category-facility' },
    '친환경': { label: '🌿 친환경', class: 'purpose-nopesticide' },
    '유기농': { label: '♻️ 유기농', class: 'purpose-organic' },
    '무농약': { label: '🍃 무농약', class: 'category-field' },
    'GAP': { label: '✅ GAP', class: 'purpose-gap' },
    '기타': { label: '📦 기타', class: 'category-other' }
};

// ========================================
// SoilSampleManager 클래스
// ========================================

class SoilSampleManager extends window.BaseSampleManager {
    constructor() {
        super({
            moduleKey: 'soil',
            moduleName: '토양',
            storageKey: STORAGE_KEY,
            sampleType: SAMPLE_TYPE,
            autoSaveFile: AUTO_SAVE_FILE,
            debug: !!window.DEBUG
        });

        // Soil-specific state
        // 수정 저장은 검정결과를 옮긴다 — 다른 창이 그 사이 같은 접수를 저장했으면 같은 이동을 두 번 하지 않게 멈춘다 (SAMPL-1-207)
        this.guardStoredTargets = true;
        this.parcels = [];
        this.parcelIdCounter = 0;
        this.resetBundleState();
        this.currentRegistrationData = null;
        this.listViewStale = true;
        this.currentSearchFilter = {
            dateFrom: '',
            dateTo: '',
            name: '',
            receptionFrom: '',
            receptionTo: '',
            lot: '',
            purpose: '',
            landClass1: LAND_CLASS1_DEFAULT, // SAMPL-1-88: 목록 기본 경지구분 = 농가의뢰 (별도 관리)
            completed: 'incomplete'
        };
        this.isFullView = false;
        this.autoSaveFileHandle = null;
        this.regionSelectionModalData = null;
        // editingId / editingGroupIds 는 Base 생성자에서 초기화 (편집 상태 표준화)
        this.pendingMailDateIds = [];

        // Pagination state (soil uses its own pagination, NOT PaginationManager)
        this.currentFlatRows = [];

        // Modal state
        this.currentParcelIdForCrop = null;
        this.tempCropAreas = [];
        this.currentSubLotParcelId = null;
        this.currentSubLotIndex = null;

        // Crop modal state (legacy)
        this.tempSelectedCrops = [];
        this.confirmedCrops = [];

        // Soil-specific DOM refs (set in cacheElements)
        this.dateInput = null;
        this.parcelsContainer = null;
        this.addParcelBtn = null;
        this.parcelsDataInput = null;
        this.emptyParcels = null;
        this.paginationContainer = null;
        this.receptionNumberInput = null;
        this.subCategorySelect = null;
        this.purposeSelect = null;
        this.landClass1Select = null;
        this.receptionMethodBtns = null;
        this.receptionMethodInput = null;
        this.navSubmitBtn = null;
        this.navResetBtn = null;
        this.selectAllCheckbox = null;
        this.logTable = null;
        this.listViewTitle = null;

        // Pagination DOM refs
        this.paginationInfo = null;
        this.itemsPerPageSelect = null;
        this.pageNumbersContainer = null;
        this.firstPageBtn = null;
        this.prevPageBtn = null;
        this.nextPageBtn = null;
        this.lastPageBtn = null;

        // Address refs
        this.addressPostcode = null;
        this.addressRoad = null;
        this.addressDetail = null;
        this.addressHidden = null;
        this.addressManager = null;

        // Modal refs
        this.cropAreaModal = null;
        this.cropAreaList = null;
        this.addCropAreaBtn = null;
        this.confirmCropAreaBtn = null;
        this.cancelCropAreaBtn = null;
        this.closeCropAreaModalBtn = null;
        this.registrationResultModal = null;
        this.resultTableBody = null;
        this.listSearchModal = null;
        this.statisticsModal = null;
        this.mailDateModal = null;
        this.regionSelectionModal = null;

        // Area formatting from shared utils
        if (window.SampleUtils) {
            this.formatArea = window.SampleUtils.formatArea;
            this.getUnitLabel = window.SampleUtils.getUnitLabel;
            this.formatAreaWithUnit = window.SampleUtils.formatAreaWithUnit;
        }

        // soil 전용 엑셀 저장 함수 추가
        if (this.FileAPI) {
            this.FileAPI.saveExcel = async function(buffer, suggestedName = 'data.xlsx') {
                if (window.isElectron) {
                    const filePath = await window.electronAPI.saveFileDialog({
                        title: '엑셀 파일 저장',
                        defaultPath: suggestedName,
                        filters: [
                            { name: 'Excel Files', extensions: ['xlsx'] },
                            { name: 'All Files', extensions: ['*'] }
                        ]
                    });
                    if (filePath) {
                        const result = await window.electronAPI.writeFile(filePath, buffer);
                        return result.success;
                    }
                    return false;
                }
                return false;
            };
        }
    }

    // ========================================
    // Override: DOM 요소 캐싱
    // ========================================

    cacheElements() {
        super.cacheElements();

        // Override different IDs (soil uses logTableBody / emptyState)
        this.tableBody = document.getElementById('logTableBody');
        this.emptyState = document.getElementById('emptyState');

        // Soil-specific elements
        this.dateInput = document.getElementById('date');
        this.parcelsContainer = document.getElementById('parcelsContainer');
        this.addParcelBtn = document.getElementById('addParcelBtn');
        this.parcelsDataInput = document.getElementById('parcelsData');
        this.emptyParcels = document.getElementById('emptyParcels');
        this.paginationContainer = document.getElementById('pagination');
        this.receptionNumberInput = document.getElementById('receptionNumber');
        this.subCategorySelect = document.getElementById('subCategory');
        this.purposeSelect = document.getElementById('purpose');
        this.landClass1Select = document.getElementById('landClass1');
        this.landClass1Tab = document.getElementById('landClass1Tab');
        // 경지구분 1차 폼/탭 option 동적 생성 (LAND_CLASS1_OPTIONS 단일 소스)
        this.populateLandClass1Options();
        this.receptionMethodBtns = document.querySelectorAll('.reception-method-btn');
        this.receptionMethodInput = document.getElementById('receptionMethod');
        this.navSubmitBtn = document.getElementById('navSubmitBtn');
        this.navResetBtn = document.getElementById('navResetBtn');
        this.selectAllCheckbox = document.getElementById('selectAll');
        this.logTable = document.getElementById('logTable');
        this.listViewTitle = document.getElementById('listViewTitle');

        // Pagination elements
        this.paginationInfo = document.getElementById('paginationInfo');
        this.itemsPerPageSelect = document.getElementById('itemsPerPage');
        this.pageNumbersContainer = document.getElementById('pageNumbers');
        this.firstPageBtn = document.getElementById('firstPage');
        this.prevPageBtn = document.getElementById('prevPage');
        this.nextPageBtn = document.getElementById('nextPage');
        this.lastPageBtn = document.getElementById('lastPage');

        // Address refs
        this.addressPostcode = document.getElementById('addressPostcode');
        this.addressRoad = document.getElementById('addressRoad');
        this.addressDetail = document.getElementById('addressDetail');
        this.addressHidden = document.getElementById('address');

        // Modal refs
        this.cropAreaModal = document.getElementById('cropAreaModal');
        this.cropAreaList = document.getElementById('cropAreaList');
        this.addCropAreaBtn = document.getElementById('addCropAreaBtn');
        this.confirmCropAreaBtn = document.getElementById('confirmCropAreaBtn');
        this.cancelCropAreaBtn = document.getElementById('cancelCropAreaBtn');
        this.closeCropAreaModalBtn = document.getElementById('closeCropAreaModal');
        this.registrationResultModal = document.getElementById('registrationResultModal');
        this.resultTableBody = document.getElementById('resultTableBody');
        this.listSearchModal = document.getElementById('listSearchModal');
        this.statisticsModal = document.getElementById('statisticsModal');
        this.mailDateModal = document.getElementById('mailDateModal');
        this.regionSelectionModal = document.getElementById('regionSelectionModal');
    }

    // ========================================
    // 경지구분 1차 (landClass1) 헬퍼
    // ========================================

    /**
     * 폼 select(#landClass1)와 목록 탭 select(#landClass1Tab) option을
     * LAND_CLASS1_OPTIONS 단일 소스로 동적 생성한다.
     */
    populateLandClass1Options() {
        if (this.landClass1Select && this.landClass1Select.options.length === 0) {
            const frag = document.createDocumentFragment();
            LAND_CLASS1_OPTIONS.forEach(value => {
                const opt = document.createElement('option');
                opt.value = value;
                opt.textContent = value;
                // selected(property)만 주면 form.reset()이 첫 옵션(개량제)으로 되돌린다 (SAMPL-1-178)
                if (value === LAND_CLASS1_DEFAULT) opt.defaultSelected = true;
                frag.appendChild(opt);
            });
            this.landClass1Select.appendChild(frag);
            this.landClass1Select.value = LAND_CLASS1_DEFAULT;
        }
        if (this.landClass1Tab && this.landClass1Tab.options.length === 0) {
            const frag = document.createDocumentFragment();
            const allOpt = document.createElement('option');
            allOpt.value = '';
            allOpt.textContent = '전체 경지구분';
            frag.appendChild(allOpt);
            LAND_CLASS1_OPTIONS.forEach(value => {
                const opt = document.createElement('option');
                opt.value = value;
                opt.textContent = value;
                frag.appendChild(opt);
            });
            this.landClass1Tab.appendChild(frag);
            this.landClass1Tab.value = LAND_CLASS1_DEFAULT; // SAMPL-1-88: 기본 농가의뢰 (전체 옵션은 유지)
        }
    }

    /**
     * 현재 폼의 경지구분 1차 값 (없으면 기본값).
     * @returns {string}
     */
    getCurrentLandClass1() {
        return (this.landClass1Select?.value) || LAND_CLASS1_DEFAULT;
    }

    /**
     * 추가 마이그레이션: 로드 시 landClass1 누락 레코드를 기본값으로 채움.
     * @returns {Array<Function>}
     */
    getAdditionalMigrations() {
        return [
            ...super.getAdditionalMigrations(),
            (logs) => {
                if (!Array.isArray(logs)) return logs;
                logs.forEach(log => {
                    if (log && (log.landClass1 === undefined || log.landClass1 === null || log.landClass1 === '')) {
                        log.landClass1 = LAND_CLASS1_DEFAULT;
                    }
                });
                return logs;
            },
            // SAMPL-1-89: 공익직불제 전용 메타 기본값 (차수·기준년도)
            (logs) => {
                if (!Array.isArray(logs)) return logs;
                logs.forEach(log => {
                    if (log && log.gongikOrder === undefined) log.gongikOrder = '1';
                    if (log && log.gongikBaseYear === undefined) log.gongikBaseYear = '';
                });
                return logs;
            },
            // SAMPL-1-161: 옛 하위필지 배정(`subLotTarget` 꼬리표)을 실제 이동으로 이관.
            // 이걸 로드 시점에 하지 않으면 사용자가 그 레코드를 열어 확정하기 전까지
            // 엑셀·목록·흙토람이 계속 상위 필지 행에 넣는다 (`migrateParcels` 주석 참조).
            (logs) => {
                if (!Array.isArray(logs)) return logs;
                let moved = 0;
                const shifted = [];
                logs.forEach(log => {
                    if (!log || !Array.isArray(log.parcels)) return;
                    const before = window.SoilResultRekey?.hasLegacyTargets(log) ? JSON.parse(JSON.stringify(log)) : null;
                    // 옵셔널 체이닝: 여기서 던지면 `loadData`의 try에 잡혀
                    // "데이터 로드 실패" 토스트만 뜨고 **목록이 통째로 안 그려진다**.
                    const n = window.SubLotIdentity?.migrateParcels?.(log.parcels) ?? 0;
                    if (n === 0) return;
                    moved += n;
                    if (before) shifted.push({ before, after: log });
                    // 🚨 최상위 요약도 함께 갱신해야 한다.
                    //    `flattenLogsForTable`·`populateFormForEdit`는 `parcel.crops`가 비면
                    //    **단일 필지에 한해** `cropsFromDisplay(log)`로 폴백한다. 이관으로
                    //    `crops`가 비었는데 `cropsDisplay`에 옛 작물명이 남아 있으면
                    //    그 폴백이 작물을 상위 행에 되살려 **하위 행과 중복 표시**된다
                    //    (독립 모델 리뷰 지적). `buildSoilLogRecord`의 비분할 계산과 같은 규칙이다.
                    const first = log.parcels[0];
                    const own = (first && Array.isArray(first.crops)) ? first.crops : [];
                    log.cropsDisplay = own.map(c => c.name).join(', ') || '-';
                    log.area = window.SoilLogRecord.totalAreaM2(own).toString();
                });
                if (moved > 0) this.log(`하위필지 배정 이관: 작물 ${moved}건`);
                if (shifted.length > 0) this.warnLegacyShift(shifted);
                return logs;
            }
        ];
    }

    // ========================================
    // Override: 뷰 초기화
    // ========================================

    initViews() {
        // 오늘 날짜 설정
        if (this.dateInput) {
            this.dateInput.value = window.BaseSampleManager.today();
        }

        // 년도 없는 옛 저장 키 → 년도별 저장소 (한 번만, Base)
        this.migrateYearlessData();

        // 리스트 뷰 제목 업데이트
        this.updateListViewTitle();

        // 페이지당 항목 수 초기화
        if (this.itemsPerPageSelect) {
            this.itemsPerPageSelect.value = this.itemsPerPage;
        }
    }

    // ========================================
    // Override: 페이지네이션 (soil은 PaginationManager 사용 안함)
    // ========================================

    initPagination() {
        // soil은 자체 페이지네이션 사용 - PaginationManager 초기화 건너뜀
        this.itemsPerPage = parseInt(localStorage.getItem('soilItemsPerPage'), 10) || 100;
    }

    // ========================================
    // Override: 렌더링 전 데이터 가공 (flattenLogsForTable)
    // ========================================

    prepareDataForRender(logs) {
        return this.flattenLogsForTable(logs);
    }

    // ========================================
    // Override: switchView (listViewStale 로직)
    // ========================================

    switchView(viewName) {
        // 뷰 전환 시 열려있는 자동완성 리스트 모두 닫기
        this.closeAllAutocomplete();

        const views = document.querySelectorAll('.view');
        const navItems = document.querySelectorAll('.nav-btn');

        views.forEach(view => view.classList.remove('active'));
        navItems.forEach(nav => nav.classList.remove('active'));

        const targetView = document.getElementById(`${viewName}View`);
        const targetNav = document.querySelector(`.nav-btn[data-view="${viewName}"]`);

        if (targetView) targetView.classList.add('active');
        if (targetNav) targetNav.classList.add('active');

        // 목록 뷰로 전환 시 데이터 변경이 있을 때만 새로고침
        if (viewName === 'list' && this.listViewStale) {
            this.filterAndRenderLogs();
            this.listViewStale = false;
        }
    }

    /**
     * 열려있는 모든 자동완성 리스트 닫기
     */
    closeAllAutocomplete() {
        document.querySelectorAll('.crop-autocomplete-list.show, .lot-address-autocomplete-list.show')
            .forEach(el => el.classList.remove('show'));
    }

    // ========================================
    // Override: updateRecordCount (no "총" prefix)
    // ========================================

    updateRecordCount() {
        if (!this.recordCountEl) return;
        const total = this.sampleLogs.length;
        const incomplete = this.sampleLogs.filter(log => !log.isComplete).length;
        if (incomplete > 0) {
            this.recordCountEl.textContent = `${total}건 (미완료 ${incomplete}건)`;
        } else {
            this.recordCountEl.textContent = `${total}건`;
        }
    }

    // ========================================
    // Override: setupReceptionMethod (different selectors)
    // ========================================

    setupReceptionMethod() {
        if (this.receptionMethodBtns) {
            this.receptionMethodBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    this.receptionMethodBtns.forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    if (this.receptionMethodInput) {
                        this.receptionMethodInput.value = btn.dataset.method;
                    }
                });
            });
        }
    }

    // ========================================
    // Override: setupEventListeners
    // ========================================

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

    // ========================================
    // Override: setupPhoneFormatting
    // ========================================

    setupPhoneFormatting() {
        const phoneInput = document.getElementById('phoneNumber');
        if (phoneInput && window.SampleUtils?.setupPhoneNumberInput) {
            window.SampleUtils.setupPhoneNumberInput(phoneInput);
        }
    }

    // ========================================
    // Override: setupFormEvents
    // ========================================

    setupFormEvents() {
        if (this.form) {
            this.form.addEventListener('submit', (e) => {
                e.preventDefault();
                // ⚠️ `submitForm`은 SAMPL-1-167에서 **async가 됐다**(등록 직전 클라우드 확인).
                //    catch를 붙이지 않으면 실패가 unhandled rejection으로 콘솔에만 남고
                //    담당자는 버튼을 눌렀는데 아무 일도 안 일어난 것으로 본다.
                Promise.resolve(this.submitForm()).catch((err) => {
                    (window.logger?.error || console.error)('접수 등록 실패', err);
                    this.showToast('등록 중 오류가 발생했습니다. 콘솔을 확인해 주세요.', 'error');
                });
            });

            // 폼 리셋 시 필지도 초기화
            this.form.addEventListener('reset', () => {
                this.bumpFormSession();   // 상단 초기화처럼 resetForm 을 거치지 않는 reset 도 기다리던 저장을 멈춘다
                setTimeout(() => {
                    this.resetBundleState();
                    this.parcels = [];
                    this.parcelIdCounter = 0;
                    if (this.parcelsContainer) this.parcelsContainer.innerHTML = '';
                    this.addParcel();
                }, 0);
            });
        }
    }

    // ========================================
    // Override: setupYearSelection (extra auto-save logic)
    // ========================================

    setupYearSelection() {
        const yearSelect = document.getElementById('yearSelect');
        const listYearSelect = document.getElementById('listYearSelect');

        // newYear 선캡처 + 편집 중 가드 — Base setupYearSelection과 동일 계약 (SAMPL-1-147)
        const handleYearChange = async (e, selectEl) => {
            const newYear = e.target.value;
            if (!this.confirmYearChangeWhileEditing(selectEl, newYear)) return;
            this.syncYearSelects(newYear);
            await this.loadYearData(newYear);
            // 로컬 모드에서만 auto-save 로드 (Firebase 모드에서는 로드 안함)
            if (window.isElectron && this.FileAPI && !window.firebaseConfig?.isEnabled()) {
                await this.loadAutoSaveForSelectedYear();
            }
            this.showToast(`${newYear}년 데이터를 불러왔습니다.`, 'success');
        };

        if (yearSelect) yearSelect.addEventListener('change', (e) => handleYearChange(e, yearSelect));
        if (listYearSelect) listYearSelect.addEventListener('change', (e) => handleYearChange(e, listYearSelect));
    }

    // ========================================
    // Override: 연도 변경 hook
    // ========================================

    onYearChange(newYear) {
        this.updateListViewTitle();
    }

    // ========================================
    // Override: 로컬 저장 (soil-specific: in-place id, 배치 동기화 없음, sessionStorage)
    // saveLogs는 Base 그대로 — saveLogsLocal → afterLocalSave (SAMPL-1-193 §1.7)
    // ========================================

    /** @returns {boolean} 용량 초과·다른 창과의 충돌이면 false, 그 밖의 예외는 던진다 */
    saveLogsLocal() {
        this.listViewStale = true;
        this._firebaseCache.delete(this.selectedYear);  // PER-9: 캐시 무효화

        // ID 보충은 제자리에서 — 복사본으로 바꾸면 밖에 넘긴 log 참조(runVerificationForModal 등)가
        // 고아가 되어 addressVerified 표시가 유실된다
        const unnamed = window.YearBucketMerge.hasUnnamed(this.sampleLogs);
        const renamed = [];
        this.sampleLogs.forEach(item => {
            if (!item.id) item.id = this.assignSavedId(item, renamed);
        });
        const ok = this.writeYearBucket(unnamed);
        if (ok) this.renameRowRefs(renamed);
        return ok;
    }

    /** 토양 접수번호는 경지구분마다 따로 센다 */
    receptionNumberKey(log) {
        const n = super.receptionNumberKey(log);
        return n ? `${log?.landClass1 || ''} ${n}`.trim() : '';
    }

    /** Firebase는 호출자가 변경분만 개별 저장한다(persistRecords·syncCommittedRecords) */
    afterLocalSave() {
        const autoSaveEnabled = localStorage.getItem('soilAutoSaveEnabled') === 'true';
        if (autoSaveEnabled && (window.isElectron ? this.FileAPI?.autoSavePath : this.autoSaveFileHandle)) {
            this.autoSaveToFile();
        }
        this.updateRecordCount();
        sessionStorage.setItem('lastSaveTime', new Date().toISOString());
    }

    /** @param {Array} records @param {Array<string>} removedIds */
    syncCommittedRecords(records, removedIds = []) {
        if (removedIds.length) this.firebaseDeleteRecords(removedIds);
        if (records.length) this.firebaseSaveRecords(records);
    }

    // ========================================
    // Firebase 개별 저장 (Quota 절감: 변경분만 write)
    // ========================================

    /**
     * 레코드를 Firestore에 개별 저장 (백그라운드, fire-and-forget)
     * @param {Array|Object} logs - 저장할 레코드 (배열 또는 단일 객체)
     */
    firebaseSaveRecords(logs, forYear = this.selectedYear) {
        if (!window.firestoreDb?.isEnabled()) return;
        const arr = Array.isArray(logs) ? logs : [logs];
        const year = parseInt(forYear, 10);
        const promises = arr
            .filter(log => log.id)
            .map(log => window.firestoreDb.save('soil', year, String(log.id), log));
        Promise.allSettled(promises).then(results => {
            // firestoreDb.save는 실패 시 throw가 아닌 false resolve → value 검사 필수
            const failed = results.filter(r => r.status === 'rejected' || r.value === false);
            if (failed.length > 0) {
                (window.logger?.error || console.error)('Firebase 저장 실패:', failed.length, '건');
                this._handleCloudSyncFailure();
            }
        });
    }

    /**
     * 레코드를 Firestore에서 개별 삭제 (백그라운드, fire-and-forget)
     * @param {Array|string} ids - 삭제할 ID (배열 또는 단일 문자열)
     */
    firebaseDeleteRecords(ids) {
        if (!window.firestoreDb?.isEnabled()) return;
        const arr = this.cloudIds(Array.isArray(ids) ? ids : [ids]);
        const year = parseInt(this.selectedYear, 10);
        const promises = arr.map(id => window.firestoreDb.delete('soil', year, String(id)));
        Promise.allSettled(promises).then(results => {
            const failed = results.filter(r => r.status === 'rejected' || r.value === false);
            if (failed.length > 0) {
                (window.logger?.error || console.error)('Firebase 삭제 실패:', failed.length, '건');
                this._handleCloudSyncFailure();
            }
        });
    }

    /**
     * 전체 데이터를 Firestore에 동기화 (대량 import 전용)
     */
    firebaseBatchSync() {
        if (!window.firestoreDb?.isEnabled()) return;
        const snapshot = [...this.sampleLogs]; // 레이스 컨디션 방지: 현재 시점 스냅샷
        if (snapshot.length === 0) return; // 빈 배열은 batchSave가 false를 반환하므로 호출 생략
        window.firestoreDb.batchSave('soil', parseInt(this.selectedYear, 10), snapshot)
            .then(ok => {
                if (ok) {
                    this._clearCloudSyncFailure();
                    this.log('Firebase 전체 동기화 완료:', snapshot.length, '건');
                } else {
                    this._handleCloudSyncFailure();
                }
            })
            .catch(err => {
                (window.logger?.error || console.error)('Firebase 전체 동기화 실패:', err);
                this._handleCloudSyncFailure();
            });
    }

    /**
     * L2: soil의 saveLogs는 로컬 전용이므로 online 복귀 재시도는 전체 동기화로 수행
     */
    _retryCloudSyncAction() {
        if (!this.saveLogs()) return; // 로컬 상태 저장 (멱등)
        this.firebaseBatchSync();     // 클라우드 전체 동기화
    }

    /**
     * persistRecords 오버라이드 — soil saveLogs는 로컬 전용이므로 Firebase 개별 동기화 (L1 Phase 3 P3-C)
     * @param {Array} newLogs - 신규/갱신 레코드 (개별 set)
     * @param {Array<string>} removedIds - 삭제할 레코드 ID (개별 delete)
     */
    persistRecords(newLogs = [], removedIds = []) {
        if (!this.saveLogs()) return false;                       // 로컬에 못 썼으면 클라우드에도 보내지 않는다
        if (removedIds.length) this.firebaseDeleteRecords(removedIds);
        if (newLogs.length) this.firebaseSaveRecords(newLogs);
        return true;
    }

    // ========================================
    // Override: deleteSample (soil-specific: inline Firebase delete)
    // ========================================

    async deleteSample(id, receptionNumber = null) {
        const beforeCount = this.sampleLogs.length;
        const removed = this.findLog(id);
        this.sampleLogs = this.sampleLogs.filter(log => this.rowRef(log) !== String(id));
        const deleted = beforeCount - this.sampleLogs.length;
        if (deleted === 0) {
            this.notifyEditTargetMissing('deleteSample', { requestedId: id }, window.BaseSampleManager.DELETE_TARGET_MISSING_MESSAGE);
            return;
        }
        const dissolved = this.dissolveTrivialBundles([window.SampleBundle.bundleIdOf(removed)]);
        if (!this.saveLogs()) return; // 못 지웠다 — 목록은 되돌려졌고 클라우드에서도 지우지 않는다
        if (dissolved.length) this.firebaseSaveRecords(dissolved);
        this.filterAndRenderLogs();
        if (deleted > 0) {
            this.showToast('삭제되었습니다.', 'success');
        }

        // Firebase에서도 삭제
        this.firebaseDeleteRecords(id);

        // 삭제한 항목이 수정 중이던 항목(그룹 수정이면 그 구성원)이면 수정 모드 취소
        this._cancelEditIfDeleted([id]);

        // 삭제된 접수번호의 기본번호를 입력란에 세팅 (재입력 편의) — 수정 중이면 그 입력란은 수정 중인 접수의 번호다
        if (receptionNumber && this.receptionNumberInput && !this.isEditing()) {
            const baseNumber = receptionNumber.split('-')[0];
            // 해당 기본번호가 더 이상 존재하지 않으면 입력란에 세팅
            const stillExists = this.sampleLogs.some(log =>
                (log.receptionNumber || '').split('-')[0] === baseNumber
            );
            if (!stillExists) {
                this.receptionNumberInput.value = baseNumber;
            }
        }
    }

    /**
     * 그룹 삭제: 같은 groupId를 가진 모든 시료를 삭제하고 접수번호를 재사용 가능하도록 세팅
     * @param {string} groupId - 삭제할 그룹 ID
     * @param {string} baseReceptionNumber - 삭제 후 세팅할 접수번호
     */
    async deleteGroup(groupId, baseReceptionNumber) {
        const groupLogs = this.sampleLogs.filter(log => log.groupId === groupId);
        const deleteIds = groupLogs.map(log => log.id);

        this.sampleLogs = this.sampleLogs.filter(log => log.groupId !== groupId);
        const dissolved = this.dissolveTrivialBundles(groupLogs.map(l => window.SampleBundle.bundleIdOf(l)));
        if (!this.saveLogs()) return; // 못 지웠다 — 목록은 되돌려졌고 클라우드에서도 지우지 않는다
        if (dissolved.length) this.firebaseSaveRecords(dissolved);
        this.filterAndRenderLogs();

        // Firebase에서도 삭제
        this.firebaseDeleteRecords(deleteIds);

        // 수정 중이던 항목이 삭제 그룹에 포함되면 수정 모드 취소
        this._cancelEditIfDeleted(deleteIds);

        // 삭제된 접수번호를 입력란에 세팅하여 재입력 편의 제공
        if (baseReceptionNumber && this.receptionNumberInput && !this.isEditing()) {
            this.receptionNumberInput.value = baseReceptionNumber;
        }

        this.showToast(`${groupLogs.length}건이 삭제되었습니다. 접수번호 ${baseReceptionNumber}번으로 재입력할 수 있습니다.`, 'success');
    }

    /**
     * 묶음 구성원 삭제 확인 (SAMPL-1-200). 확인창 두 번으로 세 가지를 고른다:
     *   1) [확인] 묶음 전체 삭제
     *   2) [확인] 이 번호만 삭제 — 대표를 지우면 다음 번호가 대표가 된다고 알린다
     *   취소 두 번 = 아무것도 지우지 않는다
     */
    confirmBundleDelete(targetLog, members) {
        const SB = window.SampleBundle;
        const label = SB.labelOf(members);
        const numbers = [...members].sort((a, b) => SB.compareReceptionNumbers(a.receptionNumber, b.receptionNumber))
            .map(l => l.receptionNumber).join(', ');
        const allSubs = this.subLotsGoingWith(members);
        if (confirm(
            `한 시료로 묶인 번호(${numbers})가 ${members.length}건 있습니다.\n` +
            `[확인] 묶음 ${label} 전체 삭제${allSubs ? ` — ${allSubs} 포함` : ''}\n` +
            '[취소] 다음 화면에서 이 번호만 삭제할지 고릅니다'
        )) {
            this.deleteBundle(SB.bundleIdOf(targetLog));
            return;
        }
        const rest = members.filter(l => l !== targetLog);
        const isRep = String(SB.representativeOf(members)?.id) === String(targetLog.id);
        const nextRep = SB.representativeOf(rest);
        const repNote = isRep && nextRep
            ? `\n⚠️ ${targetLog.receptionNumber}번은 이 묶음의 대표번호입니다. 지우면 ${nextRep.receptionNumber}번이 대표가 됩니다.`
            : '';
        const dissolveNote = SB.isTrivial(rest)
            ? '\n남는 번호가 하나뿐이라 묶음이 풀립니다.'
            : '';
        const ownSubs = this.subLotsGoingWith([targetLog]);
        const subNote = ownSubs ? `\n${ownSubs}도 함께 삭제됩니다.` : '';
        if (confirm(`${targetLog.receptionNumber}번만 삭제하시겠습니까?${subNote}${repNote}${dissolveNote}`)) {
            this.deleteSample(this.rowRef(targetLog), targetLog.receptionNumber);
        }
    }

    /** 묶음 전체 삭제 — groupId가 아니라 sampleBundleId로 고른다 */
    async deleteBundle(bundleId) {
        if (!bundleId) return;
        const members = window.SampleBundle.membersOf(this.sampleLogs, bundleId);
        const deleteIds = members.map(l => l.id);
        const gone = new Set(members);
        this.sampleLogs = this.sampleLogs.filter(l => !gone.has(l));
        if (!this.saveLogs()) return; // 못 지웠다 — 목록은 되돌려졌고 클라우드에서도 지우지 않는다
        this.filterAndRenderLogs();
        this.firebaseDeleteRecords(deleteIds);
        this._cancelEditIfDeleted(deleteIds);
        this.showToast(`묶음 ${members.length}건이 삭제되었습니다.`, 'success');
    }

    /**
     * 삭제 뒤 본번이 하나만 남은 묶음은 푼다 — 혼자 남은 번호에 「묶음」 표시가 남지 않게.
     * @param {Array<string>} bundleIds 삭제된 레코드들이 속했던 묶음
     * @returns {Array<Object>} 풀린(클라우드에 다시 써야 하는) 레코드
     */
    dissolveTrivialBundles(bundleIds) {
        const changed = [];
        const now = new Date().toISOString();
        new Set(bundleIds.filter(Boolean)).forEach(bid => {
            const rest = window.SampleBundle.membersOf(this.sampleLogs, bid);
            if (rest.length === 0 || !window.SampleBundle.isTrivial(rest)) return;
            rest.forEach(l => { l.sampleBundleId = ''; l.updatedAt = now; changed.push(l); });
        });
        return changed;
    }

    // ========================================
    // Override: renderLogs (soil-specific pagination)
    // ========================================

    renderLogs(logs) {
        if (!this.tableBody) return;
        this.tableBody.innerHTML = '';

        // SAMPL-1-89: 공익직불제 탭 선택 시 전용 컬럼(차수·경영체등록번호·기준년도) 표시 + 일괄바
        this._syncTableModeClasses();
        this._syncGongikBulkBar();

        this.updateRecordCount();

        if (!logs || logs.length === 0) {
            if (this.emptyState) this.emptyState.classList.remove('hidden');
            if (this.paginationContainer) this.paginationContainer.style.display = 'none';
            this.currentFlatRows = [];
            this.updatePaginationUI();
            return;
        }

        if (this.emptyState) this.emptyState.classList.add('hidden');
        if (this.paginationContainer) this.paginationContainer.style.display = 'flex';

        // 접수번호 기준 오름차순 정렬 (1, 1-1, 1-2, 2, 3-1 등 지원)
        const sortedLogs = [...logs].sort((a, b) => {
            const partsA = (a.receptionNumber || '').replace(/^F/, '').split('-').map(Number);
            const partsB = (b.receptionNumber || '').replace(/^F/, '').split('-').map(Number);
            for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
                const va = partsA[i] || 0;
                const vb = partsB[i] || 0;
                if (va !== vb) return va - vb;
            }
            return 0;
        });

        // 데이터 평탄화
        this.currentFlatRows = this.flattenLogsForTable(sortedLogs);

        // 페이지네이션 계산
        this.totalPages = Math.ceil(this.currentFlatRows.length / this.itemsPerPage) || 1;
        if (this.currentPage > this.totalPages) this.currentPage = this.totalPages;
        if (this.currentPage < 1) this.currentPage = 1;

        this.renderCurrentPage();
    }

    /**
     * SAMPL-1-173: 지금 화면에 **실제로 그려진** 목록 열 수.
     *
     * 모드별 열(gongik-col·gongik-hide)과 기본 숨김 열(우편번호·경지구분)이
     * 겹쳐 있어 상수로는 맞출 수 없다. 헤더 행을 그대로 세는 편이 정확하고,
     * 열을 더하거나 숨김 규칙을 바꿔도 따라온다.
     *
     * ⚠️ 목록이 화면에 없어도(다른 뷰를 보는 중) 정상값이 나온다 —
     *    `getComputedStyle`은 **그 요소 자신의** 계산값을 돌려주고 조상의
     *    `display:none`에 영향받지 않는다(독립 리뷰 실측: 17을 그대로 반환).
     *    그래서 `shown === 0`은 사실상 도달하지 않지만, 0을 넘기면 colSpan이
     *    "행 끝까지"로 해석돼 의미가 달라지므로 방어값을 남긴다.
     *
     * @returns {number} 보이는 열 수. 헤더 행 자체가 없으면 1,
     *   행은 있는데 보이는 셀이 하나도 없으면 셀 총수.
     */
    _visibleColumnCount() {
        const row = this._logTableEl()?.querySelector('thead tr');
        if (!row) return 1;
        const cells = Array.from(row.children);
        const shown = cells.filter((th) => getComputedStyle(th).display !== 'none').length;
        return shown || cells.length || 1;
    }

    /** 목록 표 요소 — `cacheElements` 전에 불릴 수 있어 DOM 조회로 폴백한다. */
    _logTableEl() {
        return this.logTable || document.getElementById('logTable');
    }

    /**
     * SAMPL-1-173: 목록 표의 **모드 클래스를 한 자리에서** 맞춘다.
     *
     * `gongik-on`(공익직불제 전용 열)과 `allclass-on`(전체 경지구분 탭)은 항상
     * 함께 갱신되어야 한다. 예전에는 이 세 줄이 `renderLogs`와 `renderCurrentPage`에
     * 그대로 복사돼 있어, 모드가 하나 더 늘면 한쪽만 고치는 사고가 나기 쉬웠다.
     *
     * ⚠️ `allclass-on`은 **경지구분 열을 되살리는** 클래스다. 평소 그 열을 감추는
     *    근거는 "탭이 이미 현재 구분을 보여 준다"인데, 그 전제가 '전체 경지구분'
     *    탭에서는 깨진다 — 12개 구분의 행이 섞이고 채번이 구분 단위로 독립이라
     *    (`reception-number.js`) 같은 접수번호가 여러 줄로 보인다.
     *
     * @returns {boolean} 공익직불제 모드 여부
     */
    _syncTableModeClasses() {
        const filter = this.currentSearchFilter?.landClass1;
        const gongikOn = filter === '공익직불제';
        const table = this._logTableEl();
        table?.classList.toggle('gongik-on', gongikOn);
        table?.classList.toggle('allclass-on', !filter);
        return gongikOn;
    }

    /**
     * SAMPL-1-173: 이미 그려진 농가 구분선의 `colSpan`을 지금 열 수에 맞춘다.
     *
     * ⚠️ **'전체 보기' 토글은 다시 그리지 않는다.** 클래스만 붙였다 뗄 뿐이라,
     *    감춰 뒀던 열(우편번호·경지구분)이 되살아나도 구분선은 렌더 당시의 값을
     *    그대로 들고 있다 — 실측(1280px): 17로 남아 선이 **217px 짧게 끊겼다**.
     *
     *    예전 하드코딩(18/19)은 실제보다 **컸는데**, 넘치는 colspan은 브라우저가
     *    잘라내므로 눈에 띄지 않았다. 정확한 계산으로 바꾸면서 모자라는 쪽 —
     *    즉 보이는 쪽 — 으로 틀어질 수 있게 됐다. 그래서 토글에서도 맞춘다.
     */
    _syncSeparatorColSpan() {
        const separators = this.tableBody?.querySelectorAll('tr.farm-separator > td');
        if (!separators || separators.length === 0) return;
        const n = this._visibleColumnCount();
        separators.forEach((td) => { /** @type {HTMLTableCellElement} */ (td).colSpan = n; });
    }

    /** SAMPL-1-89: 공익직불제 탭일 때만 차수·기준년도 일괄 적용 바 표시 */
    _syncGongikBulkBar() {
        const bar = document.getElementById('gongikBulkBar');
        if (bar) bar.style.display = (this.currentSearchFilter?.landClass1 === '공익직불제') ? '' : 'none';
    }

    /** SAMPL-1-89: 공익직불제 전체 레코드에 차수·기준년도 일괄 적용 */
    applyGongikBulk() {
        const order = document.getElementById('gongikBulkOrder')?.value || '1';
        const baseYear = document.getElementById('gongikBulkBaseYear')?.value || '';
        const targets = this.sampleLogs.filter(l => (l.landClass1 || LAND_CLASS1_DEFAULT) === '공익직불제');
        if (targets.length === 0) {
            this.showToast('공익직불제 레코드가 없습니다.', 'warning');
            return;
        }
        const orderLabel = order === '2' ? '2차' : '1차';
        if (!confirm(`${this.selectedYear}년 공익직불제 ${targets.length}건(현재 필터 무관 전체)에 차수=${orderLabel}, 기준년도=${baseYear || '(없음)'}을(를) 일괄 적용합니다. 계속하시겠습니까?`)) return;
        const now = new Date().toISOString();
        targets.forEach(l => { l.gongikOrder = order; l.gongikBaseYear = baseYear; l.updatedAt = now; });
        if (!this.persistRecords(targets)) return; // 로컬 + Firebase 동기화
        this.filterAndRenderLogs();
        this.showToast(`공익직불제 ${targets.length}건에 일괄 적용했습니다.`, 'success');
    }

    // ========================================
    // Override: setupTableEventDelegation (soil uses its own)
    // ========================================

    setupTableEventDelegation() {
        // soil handles table events in setupTypeSpecificEvents via direct delegation
        // Do not call base class setupTableEventDelegation
    }

    // ========================================
    // 접수번호 생성
    // ========================================

    /**
     * 일반 시료 다음 접수번호 (경지구분 1차별 독립 시퀀스).
     * @param {string} [landClass1] 기준 경지구분 1차 (미지정 시 현재 폼 값)
     * @returns {string}
     */
    generateNextReceptionNumber(landClass1) {
        const targetClass = landClass1 || this.getCurrentLandClass1();
        const nextNumber = window.ReceptionNumber.computeNextNumber(this.sampleLogs, targetClass);
        this.log('다음 접수번호 생성:', nextNumber, '(경지구분1차:', targetClass, ')');
        return String(nextNumber);
    }

    /**
     * 성토 시료 다음 접수번호 (경지구분 1차별 독립 시퀀스, F 접두).
     * @param {string} [landClass1] 기준 경지구분 1차 (미지정 시 현재 폼 값)
     * @returns {string}
     */
    generateNextFillReceptionNumber(landClass1) {
        const targetClass = landClass1 || this.getCurrentLandClass1();
        const nextNumber = window.ReceptionNumber.computeNextNumber(this.sampleLogs, targetClass, { fill: true });
        this.log('다음 성토 접수번호 생성: F' + nextNumber, '(경지구분1차:', targetClass, ')');
        return `F${nextNumber}`;
    }

    // ========================================
    // 엑셀 가져오기 연동 (SAMPL-1-85: SoilResultImporter)
    // ========================================

    /**
     * 지정 연도·경지구분 1차의 다음 접수번호(정수). SoilResultImporter 미리보기용.
     * @param {number|string} [year] 대상 연도 (미지정 시 현재 연도)
     * @param {string} [landClass1] 경지구분 1차 (미지정 시 농가의뢰)
     * @returns {number}
     */
    getNextNumberForClass(year, landClass1) {
        const targetClass = landClass1 || LAND_CLASS1_DEFAULT;
        const targetYear = year || this.selectedYear;
        // 현재 로드된 연도면 메모리 데이터, 아니면 해당 연도 저장소를 읽는다.
        const logs = (String(targetYear) === String(this.selectedYear))
            ? this.sampleLogs
            : SampleUtils.safeParseJSON(this.getStorageKey(targetYear), []);
        return window.ReceptionNumber.computeNextNumber(logs, targetClass);
    }

    /**
     * 지정 연도·경지구분 1차의 다음 **성토** 번호(정수). `getNextNumberForClass`의 형제.
     *
     * 미리보기는 이것을 쓰고, 폼 등록은 `generateNextFillReceptionNumber`를 쓴다.
     * 형제를 따로 둔 이유가 둘 있다 (SAMPL-2-30 🔵):
     *  1. **연도 비대칭.** `generateNextFillReceptionNumber`는 `this.sampleLogs`만 보므로
     *     연도를 무시한다. 일반 쪽은 연도를 받는데 성토만 안 받으면, 연도 선택이
     *     붙는 순간 성토 커서만 틀린 번호를 보여준다.
     *  2. **로그 소음.** 미리보기 재계산은 키 입력마다 일어난다. 그때마다
     *     `this.log(...)`가 찍히면 콘솔이 덮여 진짜 신호가 묻힌다.
     *     그래서 이 메서드는 **정수만 돌려주고 아무것도 찍지 않는다.**
     * @param {number|string} [year]
     * @param {string} [landClass1]
     * @returns {number}
     */
    getNextFillNumberForClass(year, landClass1) {
        const targetClass = landClass1 || LAND_CLASS1_DEFAULT;
        const targetYear = year || this.selectedYear;
        const logs = (String(targetYear) === String(this.selectedYear))
            ? this.sampleLogs
            : SampleUtils.safeParseJSON(this.getStorageKey(targetYear), []);
        return window.ReceptionNumber.computeNextNumber(logs, targetClass, { fill: true });
    }

    /**
     * 현재 연도 저장소에 가져온 레코드 한 건 추가 (SoilResultImporter 위임 대상).
     * receptionNumber 미지정 시 landClass1별 독립 번호를 자동 부여한다.
     * 저장은 persistRecords(L1 Phase 3 P3-C: 로컬 + Firebase 개별 동기화)로 위임.
     * @param {Object} record - { name, phoneNumber, lotAddress, cropsDisplay, area,
     *   subCategory, purpose, note, landClass1, receptionNumber? }
     * @returns {Object} 저장된 레코드(부여된 receptionNumber 포함)
     */
    addImportedRecord(record, options = {}) {
        const src = record || {};
        const landClass1 = src.landClass1 || LAND_CLASS1_DEFAULT;

        // 접수번호: 지정값 우선, 없으면 경지구분 1차별 독립 번호 자동 부여.
        //
        // 성토(subCategory='성토')는 'F' 접두의 **별 시퀀스**를 쓴다. 이 분기가 없으면
        // computeNextNumber가 일반 체계(fill=false)로 계산하며 방금 저장한 성토 레코드를
        // 제외하므로 카운터가 전진하지 않고, 가져온 성토 행 전부가 '1'로 저장된다.
        // 그 뒤로는 일반 접수의 자동채번도 1번에 고정된다 (SAMPL-1-153).
        const isFill = src.subCategory === '성토';
        const receptionNumber = (src.receptionNumber != null && String(src.receptionNumber).trim() !== '')
            ? String(src.receptionNumber).trim()
            : (isFill
                ? this.generateNextFillReceptionNumber(landClass1)
                : String(this.getNextNumberForClass(this.selectedYear, landClass1)));

        // 대장 왕복 (SAMPL-1-203): ` (산)`은 산 표시로, `고추, 배추`는 작물 둘로 되돌린다
        const { lotAddress, isMountain } = window.SoilLogRecord.splitMountainSuffix(src.lotAddress);
        const crops = window.SoilLogRecord.cropsFromImport(src.cropsDisplay, src.area);
        const cropsDisplay = crops.map(c => c.name).join(', ') || '-';
        // 작물명 없이 면적만 온 행은 종전대로 면적을 남긴다
        const area = (crops.length > 0 ? window.SoilLogRecord.totalAreaM2(crops) : window.SoilLogRecord.parseImportArea(src.area)).toString();
        const nowISO = new Date().toISOString();

        const newLog = {
            id: crypto.randomUUID(),
            receptionNumber,
            date: src.date || window.BaseSampleManager.today(),
            name: src.name || '',
            phoneNumber: src.phoneNumber || '',
            address: src.address || '',
            addressPostcode: src.addressPostcode || '',
            addressRoad: src.addressRoad || '',
            addressDetail: src.addressDetail || '',
            subCategory: src.subCategory || '-',
            purpose: src.purpose || '',
            landClass1,
            receptionMethod: src.receptionMethod || '-',
            note: src.note || '',
            // SAMPL-1-89: 공익직불제 전용 메타 (가져오기 컬럼 매핑 시 채워짐)
            businessRegNo: src.businessRegNo || '',
            gongikOrder: src.gongikOrder || '1',
            gongikBaseYear: src.gongikBaseYear || '',
            // SAMPL-1-93: 필지 PNU 코드 보존 (주소 자동완성 시 채워짐)
            basePnu: src.basePnu || '',
            createdAt: nowISO,
            updatedAt: nowISO,
            // 서브넘버 그룹(SAMPL-1-154): 같은 본번의 행들은 한 접수이므로 groupId를 공유한다.
            // 그룹이 아니면 종전대로 레코드마다 새 groupId를 만든다.
            groupId: src.groupId || crypto.randomUUID(),
            // 접수대장 「묶음」 열을 읽은 가져오기만 채운다 (SAMPL-1-200). 그 외는 묶음 아님
            sampleBundleId: src.sampleBundleId || '',
            // 묶음으로 합친 접수는 본번마다 필지 자리가 다르다 — 같으면 그룹 수정이 한 카드로 합친다
            parcelIndex: src.parcelIndex || 1,
            totalParcels: src.totalParcels || 1,
            parcels: [{
                id: crypto.randomUUID(),
                lotAddress,
                isMountain,
                // 하위필지 행은 선두 레코드 안으로 접힌다 — 꼬리표가 아니라 실제 이동이라
                // 엑셀·목록·흙토람이 모두 이 배열을 읽는다 (SAMPL-1-161).
                // ⚠️ 면적을 '0'으로 고정하면 안 된다 — 미리보기에는 보이는데
                //    저장은 0이 되어 **면적이 조용히 사라진다** (독립 리뷰 MAJOR).
                // 하위필지에는 산 표시 필드가 없고 내보내기도 붙이지 않으므로 주소를 그대로 둔다.
                subLots: Array.isArray(src.subLots)
                    ? src.subLots.map(sub => ({
                        lotAddress: sub.lotAddress || '',
                        crops: window.SoilLogRecord.cropsFromImport(sub.cropsDisplay, sub.area),
                    }))
                    : [],
                crops,
                category: src.subCategory || '',
                purpose: src.purpose || '',
                note: src.note || ''
            }],
            lotAddress,
            area,
            cropsDisplay
        };

        this.sampleLogs.push(newLog);
        // ⚠️ **대량 가져오기에서는 저장·재렌더를 미룬다** (SAMPL-1-172).
        //    `persistRecords`는 `saveLogs`를 부르고, 그것은 **배열 전체**를
        //    `JSON.stringify`해 localStorage에 쓰고 **전체를 Firestore에 batchSave**한다.
        //    행마다 부르면 배열이 커질수록 한 행당 비용도 같이 커져 O(n²)가 된다.
        //
        //    실측(Firebase 꺼짐, 로컬만): 200행 0.68초 → 1,200행 8.75초.
        //    행 6배에 시간 12.9배였고, 실제 데이터 1MB를 저장하려고 **540MB를 썼다**.
        //    Firebase를 켜면 전체 batchSave가 1,200번 나가므로 더 나쁘다.
        if (!options.defer) {
            if (!this.persistRecords([newLog])) throw new Error('로컬 저장 실패');
            this.filterAndRenderLogs();
        }
        this.log('가져오기 레코드 추가:', receptionNumber, '(경지구분1차:', landClass1, ')');
        return newLog;
    }

    /**
     * 여러 건을 한 번에 가져온다 — 저장과 재렌더를 **끝에 한 번만** 한다 (SAMPL-1-172).
     *
     * 한 건이 실패해도 나머지는 저장한다. 예전 단건 반복 경로가 그랬고,
     * 대량 입력에서 한 줄 때문에 전부 잃는 것은 담당자에게 최악이다.
     *
     * @param {Array<Object>} records
     * @returns {{added: Array<Object>, failed: Array<{record: Object, error: Error}>}}
     */
    addImportedRecords(records) {
        const list = Array.isArray(records) ? records : [];
        const added = [];
        const failed = [];
        for (const rec of list) {
            try {
                added.push(this.addImportedRecord(rec, { defer: true }));
            } catch (error) {
                failed.push({ record: rec, error });
            }
        }
        // ⚠️ 한 건도 못 넣었으면 저장하지 않는다. 빈 저장은 아무것도 바꾸지 않으면서
        //    Firestore 전체 동기화를 한 번 더 일으킨다.
        if (added.length > 0) {
            // 저장하지 못했으면 넣은 것도 없다 — 목록은 저장 전으로 되돌려졌다
            if (!this.persistRecords(added)) {
                return { added: [], failed: [...failed, ...added.map(record => ({ record, error: new Error('로컬 저장 실패') }))], saveFailed: true };
            }
            this.filterAndRenderLogs();
        }
        return { added, failed };
    }

    // ========================================
    // 접수번호 가져오기 (연도 제외)
    // ========================================

    getReceptionNumber() {
        if (!this.receptionNumberInput) {
            (window.logger?.warn || console.warn)('접수번호 입력란을 찾을 수 없습니다');
            return '';
        }
        const value = this.receptionNumberInput.value.trim();
        if (!value) {
            (window.logger?.warn || console.warn)('접수번호가 비어있습니다');
            return '';
        }
        const parts = value.split('-');
        if (parts.length >= 2) {
            const numberPart = parts.slice(1).join('-');
            this.log('접수번호 추출:', value, '->', numberPart);
            return numberPart;
        }
        this.log('접수번호 형식 확인:', value);
        return value;
    }

    // ========================================
    // 필지 관리 시스템
    // ========================================

    addParcel() {
        this.log('필지 추가 함수 호출됨');
        const parcelId = `parcel-${this.parcelIdCounter++}`;
        const parcel = {
            id: parcelId,
            lotAddress: '',
            isMountain: false,
            subLots: [],
            crops: [],
            category: '',
            purpose: '',
            note: '',
            bundleNo: 0 // 묶음 모드에서 나중에 넣은 필지는 「묶음 없음」으로 시작한다 (SAMPL-1-200)
        };
        this.parcels.push(parcel);
        this.log('생성된 필지 ID:', parcelId, '전체 필지 개수:', this.parcels.length);

        this.renderParcelCard(parcel, this.parcels.length);
        this.updateParcelsData();
        this.updateEmptyParcelsState();
        this.refreshBundleUI();
    }

    removeParcel(parcelId) {
        if (this.parcels.length > 1) {
            this.parcels = this.parcels.filter(p => p.id !== parcelId);
            const el = document.getElementById(parcelId);
            if (el) el.remove();
            this.updateParcelNumbers();
            this.updateParcelsData();
            this.refreshBundleUI();
        } else {
            alert('최소 1개의 필지가 필요합니다.');
        }
    }

    // ========================================
    // 한 시료 묶음 (SAMPL-1-200)
    // ========================================
    // 폼 상태: this.bundleMode('separate'|'bundle') + 필지별 parcel.bundleNo(0 = 묶음 없음).
    // 저장 때만 sampleBundleId로 바꾼다 — 폼은 id를 모른다.

    resetBundleState() {
        this.bundleMode = 'separate';
        this.editingBundleIdsByNo = new Map();
    }

    /** 단건 수정은 레코드 1건이라 묶음을 고를 수 없다 — 기존 묶음 값은 그대로 보존된다 */
    isBundleSelectable() {
        return !this.editingId && this.parcels.length >= 2;
    }

    refreshBundleUI() {
        if (!this.bundleMode) this.resetBundleState();
        const selectable = this.isBundleSelectable();
        if (!selectable && !this.editingId) {
            this.bundleMode = 'separate';
            this.parcels.forEach(p => { p.bundleNo = 0; });
        }
        const box = document.getElementById('sampleBundleBox');
        if (box) box.hidden = !selectable;
        document.querySelectorAll('input[name="sampleBundleMode"]').forEach(r => {
            r.checked = r.value === this.bundleMode;
        });
        const isBundle = selectable && this.bundleMode === 'bundle';
        const hint = document.getElementById('sampleBundleHint');
        if (hint) hint.hidden = !isBundle;
        const count = this.parcels.length;
        this.parcels.forEach(p => {
            if (!(p.bundleNo > 0) || p.bundleNo > count) p.bundleNo = 0;
            const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById(`parcel-bundle-${p.id}`));
            if (!sel) return;
            const opts = ['<option value="0">묶음 없음</option>'];
            for (let n = 1; n <= count; n++) opts.push(`<option value="${n}">묶음 ${n}</option>`);
            sel.innerHTML = opts.join('');
            sel.value = String(p.bundleNo || 0);
            sel.hidden = !isBundle;
        });
    }

    setBundleMode(mode) {
        this.bundleMode = mode === 'bundle' ? 'bundle' : 'separate';
        // 처음 고르면 모든 필지를 묶음 1로 둔다 — 고른 뒤 필지마다 바꿀 수 있다
        if (this.bundleMode === 'bundle' && this.parcels.every(p => !(p.bundleNo > 0))) {
            this.parcels.forEach(p => { p.bundleNo = 1; });
        }
        this.refreshBundleUI();
    }

    /**
     * 저장할 필지(validParcels) 순서대로 묶음 번호. 묶음 모드가 아니면 전부 0.
     * @returns {Array<number>}
     */
    bundleNosFor(validParcels) {
        const on = this.bundleMode === 'bundle' && this.isBundleSelectable();
        return validParcels.map(p => (on && p.bundleNo > 0 ? p.bundleNo : 0));
    }

    /**
     * 방금 저장한 레코드에서 필지별 묶음 이름('5~7'). 묶음이 아니면 ''.
     * @returns {Array<string>} 필지 순서
     */
    bundleLabelsByParcel(logs, parcelCount) {
        const index = window.SampleBundle.indexBundles(logs);
        return Array.from({ length: parcelCount }, (_, i) => {
            const rec = logs.find(l => l.parcelIndex === i + 1 && window.SampleBundle.bundleIdOf(l));
            return rec ? (index.get(window.SampleBundle.bundleIdOf(rec))?.label || '') : '';
        });
    }

    /** 필지가 하나뿐인 묶음이 있으면 막는다 — 조용히 「묶음 없음」으로 바꾸면 담당자가 고른 것과 저장이 달라진다 */
    checkBundleSelection(validParcels) {
        const lonely = window.SampleBundle.singletonBundles(this.bundleNosFor(validParcels));
        if (lonely.length === 0) return true;
        this.showToast(
            `${lonely.map(n => `묶음 ${n}`).join(', ')}에 지번이 1개뿐입니다. ` +
            '지번을 2개 이상 고르거나 「묶음 없음」으로 바꿔 주세요.', 'warning');
        return false;
    }

    updateEmptyParcelsState() {
        if (this.emptyParcels) {
            if (this.parcels.length === 0) {
                this.emptyParcels.style.display = 'block';
            } else {
                this.emptyParcels.style.display = 'none';
            }
        }
    }

    updateParcelNumbers() {
        if (!this.parcelsContainer) return;
        const cards = this.parcelsContainer.querySelectorAll('.parcel-card');
        cards.forEach((card, idx) => {
            card.querySelector('h4').textContent = `필지 ${idx + 1}`;
        });
    }

    updateParcelsData() {
        // 저장 직전에 하위필지 배정을 정리한다 (SAMPL-1-159).
        // 모달에서만 정리하면 모달을 열지 않고 저장되는 경로에서 예전 결함이 남긴
        // `'[object Object]'`가 그대로 재저장된다.
        // ⚠️ 옵셔널 체이닝을 쓰지 않는다. 모듈이 없으면 **조용한 no-op**이 되어
        //    쓰레기 값이 신호 없이 재저장된다. 이 파일의 다른 호출부(:1587·:1615·:3729)도
        //    무가드이므로 여기만 관대하면 하필 저장 경로가 가장 조용해진다.
        window.SubLotIdentity.normalizeParcels(this.parcels);
        if (this.parcelsDataInput) {
            this.parcelsDataInput.value = JSON.stringify(this.parcels);
        }
    }

    updateAllParcelNumbers() {
        this.parcels.forEach((parcel) => {
            this.updateSubLotsDisplay(parcel.id);
            this.updateCropsAreaDisplay(parcel.id);
        });
    }

    updateParcelCardsMode(isFillMode) {
        if (this.parcelsContainer) {
            if (isFillMode) {
                this.parcelsContainer.classList.add('fill-mode');
            } else {
                this.parcelsContainer.classList.remove('fill-mode');
            }
        }
    }

    // ========================================
    // 필지 카드 렌더링
    // ========================================

    renderParcelCard(parcel, index) {
        this.log('필지 카드 렌더링 시작:', parcel.id, 'index:', index);

        const card = document.createElement('div');
        card.className = 'parcel-card';
        card.id = parcel.id;

        const firstCrop = parcel.crops[0] || { name: '', area: '' };
        const parcelNumber = index;

        const parcelCategory = parcel.category || '';
        const parcelPurpose = parcel.purpose || '';
        // 하위필지 입력칸은 설정 「하위필지 접수」를 켠 PC이거나, 이미 하위필지가 있는 필지에서 보인다 (SAMPL-1-203).
        // 설정을 끈 PC에서는 한 시료의 여러 지번을 지번마다 번호를 주고 「한 시료로 묶음」으로 표시한다 (SAMPL-1-200).
        // 카드를 그릴 때 한 번 정한다 — 수정 중 하위필지를 다 지워도 그 편집 동안은 칸이 남는다.
        const showSubLots = window.SubLotSetting.showInputFor(parcel, window.SubLotSetting.isEnabled(window.localStorage));
        card.innerHTML = sanitizeHTML(`
            <div class="parcel-card-header">
                <h4>필지 ${parcelNumber}</h4>
                <div class="parcel-header-selects">
                    <select class="parcel-category-select" data-id="${parcel.id}" id="parcel-category-${parcel.id}">
                        <option value="">구분</option>
                        <option value="논" ${parcelCategory === '논' ? 'selected' : ''}>논</option>
                        <option value="밭" ${parcelCategory === '밭' ? 'selected' : ''}>밭</option>
                        <option value="과수" ${parcelCategory === '과수' ? 'selected' : ''}>과수</option>
                        <option value="시설" ${parcelCategory === '시설' ? 'selected' : ''}>시설</option>
                        <option value="임야" ${parcelCategory === '임야' ? 'selected' : ''}>임야</option>
                        <option value="성토" ${parcelCategory === '성토' ? 'selected' : ''}>성토</option>
                    </select>
                    <select class="parcel-purpose-select" data-id="${parcel.id}" id="parcel-purpose-${parcel.id}">
                        <option value="">용도</option>
                        <option value="일반재배" ${parcelPurpose === '일반재배' ? 'selected' : ''}>일반재배</option>
                        <option value="무농약" ${parcelPurpose === '무농약' ? 'selected' : ''}>무농약</option>
                        <option value="유기" ${parcelPurpose === '유기' ? 'selected' : ''}>유기</option>
                        <option value="GAP" ${parcelPurpose === 'GAP' ? 'selected' : ''}>GAP</option>
                        <option value="저탄소" ${parcelPurpose === '저탄소' ? 'selected' : ''}>저탄소</option>
                    </select>
                    <select class="parcel-bundle-select" data-id="${parcel.id}" id="parcel-bundle-${parcel.id}" aria-label="묶음" hidden></select>
                </div>
                <button type="button" class="btn-remove-parcel" data-id="${parcel.id}">삭제</button>
            </div>
            <div class="parcel-form-grid${showSubLots ? '' : ' no-sublots'}">
                <div class="parcel-left-column">
                    <div class="parcel-form-group">
                        <label for="lot-address-${parcel.id}">
                            필지 주소 (주 지번) <span class="label-hint">* 리+지번 입력 후 Enter</span>
                        </label>
                        <div class="lot-address-row" style="display:flex; gap:0.5rem; align-items:flex-start;">
                            <div class="lot-address-autocomplete-wrapper" style="flex:1; min-width:0;">
                                <input type="text" class="lot-address-input"
                                       id="lot-address-${parcel.id}"
                                       name="lot-address-${parcel.id}"
                                       data-id="${parcel.id}"
                                       placeholder="예: 문단리 224, 문단리 산 423"
                                       value="${escapeAttr(parcel.lotAddress)}">
                                <ul class="lot-address-autocomplete-list" id="lotAutocomplete-${parcel.id}"></ul>
                            </div>
                            <button type="button" class="mountain-btn" data-id="${parcel.id}" data-active="${parcel.isMountain ? 'true' : 'false'}" aria-pressed="${parcel.isMountain ? 'true' : 'false'}" style="flex:0 0 auto; padding:0.5rem 1rem; border:1px solid ${parcel.isMountain ? '#f59e0b' : '#d1d5db'}; border-radius:0.5rem; background:${parcel.isMountain ? '#fef3c7' : '#f9fafb'}; color:${parcel.isMountain ? '#92400e' : '#374151'}; font-weight:${parcel.isMountain ? '600' : 'normal'}; font-size:0.875rem; cursor:pointer; user-select:none; white-space:nowrap; transition:all 0.15s;">산</button>
                        </div>
                    </div>
                    <div class="crop-area-row">
                        <div class="parcel-form-group">
                            <label for="crop-direct-${parcel.id}">작물명</label>
                            <div class="crop-autocomplete-wrapper">
                                <input type="text" class="crop-direct-input"
                                       id="crop-direct-${parcel.id}"
                                       name="crop-direct-${parcel.id}"
                                       data-id="${parcel.id}"
                                       placeholder="예: 고추"
                                       value="${escapeAttr(firstCrop.name)}">
                                <ul class="crop-autocomplete-list" id="autocomplete-direct-${parcel.id}"></ul>
                            </div>
                        </div>
                        <div class="parcel-form-group">
                            <label for="area-direct-${parcel.id}">면적</label>
                            <div class="area-input-group">
                                <input type="number" class="area-direct-input"
                                       id="area-direct-${parcel.id}"
                                       name="area-direct-${parcel.id}"
                                       data-id="${parcel.id}"
                                       placeholder="면적"
                                       value="${escapeAttr(firstCrop.area)}">
                                <div class="area-unit-toggle" id="area-unit-${parcel.id}" data-id="${parcel.id}" data-unit="${escapeAttr(firstCrop.unit || 'm2')}">
                                    <button type="button" class="unit-btn ${(!firstCrop.unit || firstCrop.unit === 'm2') ? 'active' : ''}" data-value="m2">㎡</button>
                                    <button type="button" class="unit-btn ${firstCrop.unit === 'pyeong' ? 'active' : ''}" data-value="pyeong">평</button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <button type="button" class="btn-add-crop-compact" data-id="${parcel.id}">
                        <span>+</span> 추가 작물
                    </button>
                    <div class="crops-area-container" id="cropsArea-${parcel.id}">
                        ${this._renderAdditionalCrops(parcel)}
                    </div>
                </div>
                ${showSubLots ? `<div class="parcel-right-column">
                    <div class="parcel-form-group">
                        <label for="sub-lot-${parcel.id}">하위 필지</label>
                        <div class="sub-lot-input-wrapper">
                            <div class="lot-address-autocomplete-wrapper">
                                <input type="text" class="sub-lot-input"
                                       id="sub-lot-${parcel.id}"
                                       name="sub-lot-${parcel.id}"
                                       data-id="${parcel.id}"
                                       placeholder="예: 문단리 224, 문단리 산 423">
                                <ul class="lot-address-autocomplete-list" id="subLotAutocomplete-${parcel.id}"></ul>
                            </div>
                            <button type="button" class="btn-add-sub-lot-icon" data-id="${parcel.id}" title="하위 필지 추가">+</button>
                        </div>
                        <div class="sub-lots-container" id="subLots-${parcel.id}">
                            ${this._renderSubLots(parcel, parcelNumber)}
                        </div>
                    </div>
                </div>` : ''}
                <div class="parcel-note-row">
                    <div class="parcel-form-group parcel-note-group">
                        <label for="parcel-note-${parcel.id}">기타주소</label>
                        <input type="text" class="parcel-note-input"
                               id="parcel-note-${parcel.id}"
                               name="parcel-note-${parcel.id}"
                               data-id="${parcel.id}"
                               placeholder="예: 1동, 2동"
                               value="${escapeAttr(parcel.note || '')}">
                    </div>
                </div>
                <div class="parcel-summary" id="summary-${parcel.id}">
                    ${this.renderParcelSummary(parcel)}
                </div>
            </div>
        `);

        if (!this.parcelsContainer) {
            (window.logger?.error || console.error)('parcelsContainer를 찾을 수 없습니다!');
            return;
        }

        this.parcelsContainer.appendChild(card);

        // 이벤트 바인딩
        this.bindDirectCropAutocomplete(parcel.id);
        this.bindLotAddressAutocomplete(parcel.id);
        this.bindSubLotAutocomplete(parcel.id);
        this.bindAreaUnitConversion(parcel.id);
        this.bindParcelSelects(parcel.id);
    }

    _renderAdditionalCrops(parcel) {
        const formatAreaWithUnit = this.formatAreaWithUnit || window.SampleUtils?.formatAreaWithUnit || ((v) => v);
        return parcel.crops.slice(1).map((crop, idx) => {
            const safeCropName = escapeHTML(crop.name);
            return `
                <div class="crop-area-item" data-index="${idx + 1}">
                    <span class="crop-name">${safeCropName}</span>
                    <span class="crop-area">${formatAreaWithUnit(crop.area, crop.unit || 'm2')}</span>
                    <button type="button" class="remove-crop-area">&times;</button>
                </div>
            `;
        }).join('');
    }

    _renderSubLotCard(parcel, subLot, idx, parcelNumber) {
        const formatArea = this.formatArea || window.SampleUtils?.formatArea || ((v) => v);
        const number = `${parcelNumber}-${idx + 1}`;
        const lotAddress = typeof subLot === 'string' ? subLot : subLot.lotAddress;
        const crops = typeof subLot === 'string' ? [] : (subLot.crops || []);
        const subLotCropsId = `subLotCrops-${parcel.id}-${idx}`;
        const safeLotAddress = escapeHTML(lotAddress);
        return `
            <div class="sub-lot-card">
                <div class="sub-lot-card-header">
                    <div class="sub-lot-info">
                        <span class="sub-lot-number">${number}</span>
                        <span class="sub-lot-value">${safeLotAddress}</span>
                    </div>
                    <button type="button" class="remove-sub-lot" data-index="${idx}">&times;</button>
                </div>
                <div class="sub-lot-crops-list" id="${subLotCropsId}">
                    ${crops.map((crop, cropIdx) => {
                        const safeCropName = escapeHTML(crop.name);
                        return `
                        <div class="sub-lot-crop-item">
                            <span class="crop-name">${safeCropName}</span>
                            <div class="crop-area-info">
                                <span class="crop-area">${formatArea(crop.area)} m²</span>
                                <button type="button" class="remove-sublot-crop" data-sublot-index="${idx}" data-crop-index="${cropIdx}">&times;</button>
                            </div>
                        </div>
                    `;}).join('')}
                </div>
                <button type="button" class="btn-add-sublot-crop" data-parcel-id="${parcel.id}" data-sublot-index="${idx}">
                    + 작물 추가
                </button>
            </div>
        `;
    }

    _renderSubLots(parcel, parcelNumber) {
        return parcel.subLots.map((subLot, idx) =>
            this._renderSubLotCard(parcel, subLot, idx, parcelNumber)
        ).join('');
    }

    // ========================================
    // 필지별 구분/목적 드롭다운 이벤트 바인딩
    // ========================================

    bindParcelSelects(parcelId) {
        const categorySelect = document.getElementById(`parcel-category-${parcelId}`);
        const purposeSelectEl = document.getElementById(`parcel-purpose-${parcelId}`);

        const toggleHasValue = (selectEl) => {
            selectEl.classList.toggle('has-value', selectEl.value !== '');
        };

        if (categorySelect) {
            toggleHasValue(categorySelect);
            categorySelect.addEventListener('change', (e) => {
                toggleHasValue(e.target);
                const parcel = this.parcels.find(p => p.id === parcelId);
                if (parcel) {
                    parcel.category = e.target.value;
                    this.updateParcelsData();
                }
            });
        }

        if (purposeSelectEl) {
            toggleHasValue(purposeSelectEl);
            purposeSelectEl.addEventListener('change', (e) => {
                toggleHasValue(e.target);
                const parcel = this.parcels.find(p => p.id === parcelId);
                if (parcel) {
                    parcel.purpose = e.target.value;
                    this.updateParcelsData();
                }
            });
        }
    }

    // ========================================
    // 면적 단위 변환 이벤트 바인딩
    // ========================================

    bindAreaUnitConversion(parcelId) {
        const areaInput = document.getElementById(`area-direct-${parcelId}`);
        const unitToggle = document.getElementById(`area-unit-${parcelId}`);

        if (!areaInput || !unitToggle) return;

        const unitButtons = unitToggle.querySelectorAll('.unit-btn');
        unitButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                const newUnit = btn.dataset.value;
                const previousUnit = unitToggle.dataset.unit;
                if (newUnit === previousUnit) return;
                unitButtons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                unitToggle.dataset.unit = newUnit;
                this.updateFirstCrop(parcelId);
            });
        });
    }

    // ========================================
    // 필지 주소 자동완성 바인딩
    // ========================================

    bindLotAddressAutocomplete(parcelId) {
        const lotInput = document.querySelector(`.lot-address-input[data-id="${parcelId}"]`);
        const autocompleteList = document.getElementById(`lotAutocomplete-${parcelId}`);
        window.AddressAutocomplete.bind(lotInput, autocompleteList, {
            regionKeys: ['bonghwa', 'yeongju', 'uljin'],
            onInput: () => this.updateParcelLotAddress(parcelId),
            onSelect: (_value, ctx) => {
                // 산 필지 선택 시 parcel.isMountain + 토글 버튼 자동 동기화
                if (ctx && typeof ctx.isMountain === 'boolean') {
                    this.syncMountainCheckbox(parcelId, ctx.isMountain);
                }
                this.updateParcelLotAddress(parcelId);
            },
            onShowModal: (result) => this.showRegionSelectionModal(result, parcelId, lotInput),
        });
    }

    /**
     * 산 필지 버튼 + parcel.isMountain 상태 동기화
     */
    syncMountainCheckbox(parcelId, isMountain) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        if (parcel) parcel.isMountain = !!isMountain;
        this.applyMountainToggleStyle(parcelId, !!isMountain);
    }

    /**
     * '산' 버튼 외관 갱신 (data-active + 색 팔레트)
     */
    applyMountainToggleStyle(parcelId, isMountain) {
        const btn = document.querySelector(`.mountain-btn[data-id="${parcelId}"]`);
        if (!btn) return;
        btn.dataset.active = isMountain ? 'true' : 'false';
        btn.setAttribute('aria-pressed', isMountain ? 'true' : 'false');
        btn.style.background = isMountain ? '#fef3c7' : '#f9fafb';
        btn.style.borderColor = isMountain ? '#f59e0b' : '#d1d5db';
        btn.style.color = isMountain ? '#92400e' : '#374151';
        btn.style.fontWeight = isMountain ? '600' : 'normal';
    }

    // ========================================
    // 하위 지번 자동완성 바인딩
    // ========================================

    bindSubLotAutocomplete(parcelId) {
        const subLotInput = document.querySelector(`.sub-lot-input[data-id="${parcelId}"]`);
        const autocompleteList = document.getElementById(`subLotAutocomplete-${parcelId}`);
        if (!subLotInput || !autocompleteList) return; // 하위필지 칸이 없는 카드 (SAMPL-1-200)
        window.AddressAutocomplete.bind(subLotInput, autocompleteList, {
            regionKeys: ['bonghwa', 'yeongju', 'uljin'],
            onShowModal: (result) => this.showRegionSelectionModal(result, parcelId, subLotInput),
        });
    }

    // ========================================
    // 직접 입력 자동완성 바인딩
    // ========================================

    bindDirectCropAutocomplete(parcelId) {
        const cropInput = document.querySelector(`.crop-direct-input[data-id="${parcelId}"]`);
        const autocompleteList = document.getElementById(`autocomplete-direct-${parcelId}`);

        if (!cropInput || !autocompleteList) return;

        cropInput.addEventListener('input', (e) => {
            const value = e.target.value.trim().toLowerCase();
            if (value.length > 0 && typeof CROP_DATA !== 'undefined') {
                const matches = CROP_DATA.filter(crop =>
                    crop.name.toLowerCase().includes(value)
                ).slice(0, 8);

                if (matches.length > 0) {
                    autocompleteList.innerHTML = '';
                    matches.forEach(crop => {
                        const li = document.createElement('li');
                        li.dataset.code = crop.code || '';
                        li.dataset.name = crop.name || '';
                        li.textContent = `${crop.name} (${crop.category})`;
                        autocompleteList.appendChild(li);
                    });
                    autocompleteList.classList.add('show');
                } else {
                    autocompleteList.classList.remove('show');
                }
            } else {
                autocompleteList.classList.remove('show');
            }
            this.updateFirstCrop(parcelId);
        });

        cropInput.addEventListener('blur', () => {
            setTimeout(() => { autocompleteList.classList.remove('show'); }, 200);
        });

        autocompleteList.addEventListener('click', (e) => {
            if (e.target.tagName === 'LI') {
                const name = e.target.dataset.name;
                cropInput.value = name;
                autocompleteList.classList.remove('show');
                this.updateFirstCrop(parcelId);
                const areaInput = document.querySelector(`.area-direct-input[data-id="${parcelId}"]`);
                if (areaInput) areaInput.focus();
            }
        });
    }

    // ========================================
    // 필지 주소 업데이트
    // ========================================

    updateParcelLotAddress(parcelId) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        const lotInput = document.querySelector(`.lot-address-input[data-id="${parcelId}"]`);

        if (parcel && lotInput) {
            const newValue = lotInput.value.trim();
            if (!newValue) {
                this.showToast('필지 주소를 입력해주세요.', 'warning');
                lotInput.focus();
                return;
            }
            parcel.lotAddress = newValue;
            this.updateParcelsData();
            this.updateParcelSummary(parcelId);
        }
    }

    // ========================================
    // 첫 번째 작물 업데이트
    // ========================================

    updateFirstCrop(parcelId) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        const cropInput = document.querySelector(`.crop-direct-input[data-id="${parcelId}"]`);
        const areaInput = document.querySelector(`.area-direct-input[data-id="${parcelId}"]`);
        const unitToggle = document.getElementById(`area-unit-${parcelId}`);

        if (!parcel || !cropInput || !areaInput) return;

        const cropName = cropInput.value.trim();
        const cropArea = areaInput.value.trim();
        const unit = unitToggle ? unitToggle.dataset.unit : 'm2';

        // ⚠️ 판정 기준은 **이름**이다 (면적은 나중에 채울 수 있다).
        //    예전에는 `cropName && cropArea` 둘 다 있어야 기록했는데, 확정 필터가
        //    이름만 보도록 완화되면서(SAMPL-1-161) 면적 없는 작물이 정상 데이터가 됐다.
        //    옛 기준을 그대로 두면 그 작물의 이름을 고쳐도 **반영되지 않고**,
        //    아래 else 분기로 떨어져 사라지기까지 했다 (독립 모델·코드리뷰 지적).
        if (cropName) {
            if (parcel.crops.length === 0) {
                parcel.crops.push({ name: cropName, area: cropArea, code: '', unit: unit });
            } else {
                parcel.crops[0].name = cropName;
                parcel.crops[0].area = cropArea;
                parcel.crops[0].unit = unit;
            }
        } else {
            // ⚠️ 판정 기준은 **이름**이다. 예전에는 면적이 비어도 지웠는데,
            //    확정 필터가 이름만 보도록 완화되면서(SAMPL-1-161) 면적 없는 작물이
            //    정상적으로 `parcel.crops`에 들어오게 됐다. 옛 기준을 그대로 두면
            //    사용자가 인라인 칸을 건드리는 순간 그 작물이 사라진다
            //    (독립 모델 리뷰 지적). 두 경로가 같은 기준을 써야 한다.
            // 작물이 하나면 이름·면적을 다 지울 때 바로 지운다
            if (parcel.crops.length === 1 && (!parcel.crops[0].name || !cropArea)) {
                parcel.crops = [];
            }
        }
        // 작물이 여럿이면 다 비운 첫 칸은 저장 때 지운다 (applyFirstCropInputs)
        parcel._clearFirstCrop = !cropName && !cropArea && parcel.crops.length > 1;

        this.updateParcelSummary(parcelId);
        this.updateParcelsData();
    }

    // ========================================
    // 필지 요약 렌더링
    // ========================================

    renderParcelSummary(parcel) {
        // ⚠️ **개수는 이름 기준, 면적 합산만 면적 기준이다.**
        //    예전에는 `c.name && c.area`로 한 번에 걸러, 면적을 아직 안 채운 작물이
        //    카드에는 보이는데 요약은 `작물 수: 0개`라고 말했다. 담당자가
        //    "입력이 안 먹었나" 하고 다시 넣으면 중복 입력이 된다.
        //    확정 필터·`updateFirstCrop`·저장이 모두 이름 기준이므로 여기도 맞춘다 (SAMPL-1-161).
        const allCrops = [
            ...parcel.crops,
            ...parcel.subLots.flatMap(subLot => {
                if (typeof subLot === 'string') return [];
                return subLot.crops || [];
            })
        ].filter(c => c && c.name);

        let m2Total = 0;
        let pyeongTotal = 0;
        allCrops.forEach(crop => {
            const area = parseFloat(crop.area) || 0;
            if (crop.unit === 'pyeong') {
                pyeongTotal += area;
            } else {
                m2Total += area;
            }
        });

        const cropCount = allCrops.length;
        const subLotCount = parcel.subLots.length;

        const areaParts = [];
        if (m2Total > 0) areaParts.push(`${m2Total.toLocaleString()} ㎡`);
        if (pyeongTotal > 0) areaParts.push(`${pyeongTotal.toLocaleString()} 평`);
        const areaDisplay = areaParts.length > 0 ? areaParts.join(' / ') : '0';

        return `
            <div class="summary-item">
                <span>하위 필지:</span>
                <span>${subLotCount}개</span>
            </div>
            <div class="summary-item">
                <span>작물 수:</span>
                <span>${cropCount}개</span>
            </div>
            <div class="summary-item total-area">
                <span>총 면적:</span>
                <span>${areaDisplay}</span>
            </div>
        `;
    }

    updateParcelSummary(parcelId) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        const summaryEl = document.getElementById(`summary-${parcelId}`);
        if (summaryEl && parcel) {
            summaryEl.innerHTML = sanitizeHTML(this.renderParcelSummary(parcel));
        }
    }

    // ========================================
    // 하위 지번 표시 업데이트
    // ========================================

    updateSubLotsDisplay(parcelId) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        const parcelIndex = this.parcels.indexOf(parcel) + 1;
        const container = document.getElementById(`subLots-${parcelId}`);
        if (!container || !parcel) return;

        const formatAreaWithUnit = this.formatAreaWithUnit || window.SampleUtils?.formatAreaWithUnit || ((v) => v);

        container.innerHTML = sanitizeHTML(parcel.subLots.map((subLot, idx) => {
            const number = `${parcelIndex}-${idx + 1}`;
            const lotAddress = typeof subLot === 'string' ? subLot : subLot.lotAddress;
            const crops = typeof subLot === 'string' ? [] : (subLot.crops || []);
            const subLotCropsId = 'subLotCrops-' + parcelId + '-' + idx;
            const safeLotAddress = escapeHTML(lotAddress);
            return `
                <div class="sub-lot-card bg-slate-50 dark:bg-zinc-800/50 p-3 rounded-lg border border-slate-200 dark:border-zinc-700">
                    <div class="flex items-center justify-between mb-2">
                        <div class="flex items-center gap-2">
                            <span class="sub-lot-number bg-primary text-white px-2 py-1 rounded text-xs font-bold">` + number + `</span>
                            <span class="sub-lot-value font-medium text-slate-800 dark:text-slate-200">` + safeLotAddress + `</span>
                        </div>
                        <button type="button" class="remove-sub-lot text-slate-400 hover:text-red-500 dark:text-zinc-500 dark:hover:text-red-400 text-lg" data-index="` + idx + `">&times;</button>
                    </div>
                    <div class="sub-lot-crops-list space-y-1" id="` + subLotCropsId + `">
                        ` + crops.map((crop, cropIdx) => {
                            const safeCropName = escapeHTML(crop.name);
                            return `
                            <div class="flex items-center justify-between bg-white dark:bg-zinc-900 px-2 py-1.5 rounded text-xs">
                                <span class="font-medium text-slate-700 dark:text-slate-300">` + safeCropName + `</span>
                                <div class="flex items-center gap-2">
                                    <span class="text-slate-600 dark:text-slate-400">` + formatAreaWithUnit(crop.area, crop.unit || 'm2') + `</span>
                                    <button type="button" class="remove-sublot-crop text-slate-400 hover:text-red-500 text-sm" data-sublot-index="` + idx + `" data-crop-index="` + cropIdx + `">&times;</button>
                                </div>
                            </div>
                        `;}).join('') + `
                    </div>
                    <button type="button" class="btn-add-sublot-crop mt-2 w-full text-xs text-primary hover:text-primary-hover font-medium py-1.5 border border-dashed border-primary rounded hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors" data-parcel-id="` + parcelId + `" data-sublot-index="` + idx + `">
                        + 작물 추가
                    </button>
                </div>
            `;
        }).join(''));
    }

    // ========================================
    // 작물 면적 표시 업데이트
    // ========================================

    updateCropsAreaDisplay(parcelId) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        if (!parcel) return;
        const container = document.getElementById(`cropsArea-${parcelId}`);
        if (!container) return;

        const formatAreaWithUnit = this.formatAreaWithUnit || window.SampleUtils?.formatAreaWithUnit || ((v) => v);

        container.innerHTML = sanitizeHTML(parcel.crops.slice(1).map((crop, idx) => {
            const subLotLabel = this.getSubLotLabel(crop.subLotTarget, parcel);
            const safeCropName = escapeHTML(crop.name);
            const safeSubLotLabel = escapeHTML(subLotLabel);
            return `
                <div class="crop-area-item" data-index="${idx + 1}">
                    <span class="crop-name">${safeCropName}</span>
                    <span class="crop-area">${formatAreaWithUnit(crop.area, crop.unit || 'm2')}</span>
                    ${subLotLabel ? `<span class="crop-sublot">${safeSubLotLabel}</span>` : ''}
                    <button type="button" class="remove-crop-area">&times;</button>
                </div>
            `;
        }).join(''));
    }

    /**
     * 인라인 첫 작물 입력란을 `parcel.crops[0]`에 다시 맞춘다 (SAMPL-1-161).
     *
     * ## 🚨 이걸 부르지 않으면 작물이 파괴된다
     * 필지 카드의 `작물`·`면적` 입력란은 `parcel.crops[0]`에 바인딩돼 있다(`renderParcelCard`).
     * 그런데 `updateCropsAreaDisplay`는 `parcel.crops.slice(1)`만 다시 그리므로
     * **첫 작물 입력란은 갱신되지 않는다.**
     *
     * 첫 작물을 하위필지로 배정하면 `parcel.crops`에서 빠지면서 두 번째 작물이 0번이 되는데,
     * 화면 입력란은 여전히 옛 작물을 보여준다. 사용자가 그 칸을 한 글자라도 건드리면
     * `updateFirstCrop`이 스테일 값을 `parcel.crops[0]`에 써서 **두 번째 작물을 덮어쓴다.**
     * 작물이 하나뿐이면 `parcel.crops`가 비어 `push`가 일어나 상위·하위 **양쪽에 존재**하게
     * 되고, 엑셀 행이 중복되며 총면적이 두 배가 된다.
     * @param {string} parcelId
     */
    syncFirstCropInputs(parcelId) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        if (!parcel) return;
        const firstCrop = parcel.crops[0] || { name: '', area: '', unit: 'm2' };
        const cropInput = document.querySelector(`.crop-direct-input[data-id="${parcelId}"]`);
        const areaInput = document.querySelector(`.area-direct-input[data-id="${parcelId}"]`);
        const unitToggle = document.getElementById(`area-unit-${parcelId}`);
        parcel._clearFirstCrop = false;
        if (cropInput) cropInput.value = firstCrop.name || '';
        if (areaInput) areaInput.value = firstCrop.area || '';
        if (unitToggle) {
            const unit = firstCrop.unit || 'm2';
            unitToggle.dataset.unit = unit;
            unitToggle.querySelectorAll('.unit-btn').forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.value === unit);
            });
        }
    }

    /**
     * 저장 직전에 첫 작물 칸을 확정한다 (SAMPL-1-226).
     * 이름 없는 작물은 저장에서 빠지므로 면적만 남긴 칸은 막고, 다 비운 칸의 작물은 실제로 지운다.
     * 입력 중에 바로 지우지 않는 것은 뒤 작물이 첫 칸으로 당겨져 이어지는 입력에 덮이기 때문이다.
     * @returns {boolean} 저장을 계속해도 되면 true
     */
    applyFirstCropInputs(parcels) {
        for (const p of parcels) {
            const cropInput = document.querySelector(`.crop-direct-input[data-id="${p.id}"]`);
            const areaInput = document.querySelector(`.area-direct-input[data-id="${p.id}"]`);
            if (cropInput && areaInput && !cropInput.value.trim() && areaInput.value.trim()) {
                this.showToast('작물명 없이 면적만 입력된 필지가 있습니다. 작물명을 입력하거나 면적을 지워 주세요.', 'warning');
                cropInput.focus();
                return false;
            }
        }
        parcels.forEach(p => {
            if (!p._clearFirstCrop) return;
            p.crops.shift();
            this.syncFirstCropInputs(p.id);
            this.updateCropsAreaDisplay(p.id);
            this.updateParcelSummary(p.id);
        });
        this.updateParcelsData();
        return true;
    }

    getSubLotLabel(subLotTarget, parcel) {
        // ⚠️ 예전에는 `subLots.indexOf(subLotTarget)`로 비교했다. 하위필지가 객체면
        //    문자열과 절대 같지 않아 **항상 라벨이 사라졌다** (SAMPL-1-159).
        return window.SubLotIdentity.labelOf(subLotTarget, parcel?.subLots);
    }

    // ========================================
    // 작물+면적 입력 모달
    // ========================================

    openCropAreaModal(parcelId) {
        this.currentParcelIdForCrop = parcelId;
        const parcel = this.parcels.find(p => p.id === parcelId);
        // 상위 작물 + **하위필지 작물까지 함께** 모은다 (SAMPL-1-161).
        // 배정이 실제 이동이 됐으므로, 하위필지 작물도 보여야 배정을 되돌리거나 옮길 수 있다.
        // 소속은 `subLotTarget`으로 표시되고 확정 시 그 값에 따라 다시 나뉜다.
        this.tempCropAreas = window.SubLotIdentity.collectCrops(parcel).map(c => ({
            ...c,
            // 예전 데이터에 남은 `'[object Object]'`·삭제된 대상은 여기서 정리한다 (SAMPL-1-159).
            // `resolveTarget`이 아니라 `resolveForEdit`다 — 판정할 수 없을 때 원값을 보존한다.
            subLotTarget: window.SubLotIdentity.resolveForEdit(c.subLotTarget, parcel.subLots)
        }));
        this.renderCropAreaModal();
        if (this.cropAreaModal) this.cropAreaModal.classList.remove('hidden');
    }

    getSubLotOptions(parcelId) {
        const parcel = this.parcels.find(p => p.id === parcelId);
        if (!parcel) return [];
        // 식별자는 **주소**다 (SAMPL-1-159). 하위필지 원소가 문자열(구)·객체(신)로
        // 섞여 있어 양쪽에서 주소를 뽑아 키로 쓴다. 인덱스를 쓰지 않은 이유는
        // 하위필지 삭제(:3740 splice)로 순서가 밀리면 조용히 딴 것을 가리키기 때문이다.
        return window.SubLotIdentity.buildOptions(parcel.subLots);
    }

    closeCropAreaModalFn() {
        if (this.cropAreaModal) this.cropAreaModal.classList.add('hidden');
        this.currentParcelIdForCrop = null;
        // ⚠️ 하위필지 상태를 반드시 지운다 (SAMPL-1-159).
        //    예전에는 취소로 닫아도 남아, 다음에 **상위 필지** 작물 모달을 열었을 때
        //    그 작물이 하위필지로 잘못 귀속돼 저장됐다(적대적 검증 실측).
        //    하위필지 작물은 엑셀·흙토람이 실제로 읽으므로 조용한 데이터 오귀속이다.
        //    `confirmCropArea`는 정상 확정 시에만 지웠기 때문에 취소 경로가 새고 있었다.
        this.currentSubLotParcelId = null;
        this.currentSubLotIndex = null;
        this.tempCropAreas = [];
    }

    renderCropAreaModal() {
        if (this.tempCropAreas.length === 0) {
            this.tempCropAreas.push({ name: '', area: '', code: '', subLotTarget: 'all' });
        }

        const subLotOptions = this.getSubLotOptions(this.currentParcelIdForCrop || this.currentSubLotParcelId);
        // ⚠️ 하위필지 자신의 작물 모달에서는 하위필지 선택을 **렌더하지 않는다** (SAMPL-1-159).
        //    그 모달의 작물은 이미 그 하위필지 것인데, 선택이 뜨면 **다른 하위필지를 가리키게**
        //    저장할 수 있다. 화면은 '전체'로 보이는데 상태는 undefined인 불일치도 생긴다.
        //    이 값은 어디서도 읽히지 않아 조용한 모순 데이터로만 남는다.
        const isSubLotOwnModal = this.currentSubLotParcelId !== null && this.currentSubLotParcelId !== undefined;
        const hasSubLots = !isSubLotOwnModal && subLotOptions.length > 1;

        if (!this.cropAreaList) return;

        this.cropAreaList.innerHTML = sanitizeHTML(this.tempCropAreas.map((crop, idx) => `
            <div class="crop-area-input-row" data-index="${idx}">
                <div class="crop-select-wrapper crop-autocomplete-wrapper">
                    <input type="text" class="crop-search-input"
                           id="crop-search-${idx}"
                           name="crop-search-${idx}"
                           placeholder="작물명 검색..."
                           value="${escapeAttr(crop.name)}"
                           data-index="${idx}">
                    <ul class="crop-autocomplete-list" id="autocomplete-${idx}"></ul>
                </div>
                <div class="area-input-wrapper">
                    <input type="number" class="area-input"
                           id="area-input-${idx}"
                           name="area-input-${idx}"
                           placeholder="면적"
                           value="${escapeAttr(crop.area ?? '')}"
                           data-index="${idx}">
                    <div class="area-unit-toggle area-unit-modal-toggle"
                         id="area-unit-modal-${idx}"
                         data-index="${idx}"
                         data-unit="${escapeAttr(crop.unit || 'm2')}">
                        <button type="button" class="unit-btn ${(!crop.unit || crop.unit === 'm2') ? 'active' : ''}" data-value="m2">㎡</button>
                        <button type="button" class="unit-btn ${crop.unit === 'pyeong' ? 'active' : ''}" data-value="pyeong">평</button>
                    </div>
                </div>
                ${hasSubLots ? `
                <div class="sublot-select-wrapper">
                    <select class="sublot-select"
                            id="sublot-select-${idx}"
                            name="sublot-select-${idx}"
                            data-index="${idx}">
                        ${subLotOptions.map(opt => `
                            <option value="${escapeAttr(opt.value)}" ${crop.subLotTarget === opt.value ? 'selected' : ''}>
                                ${escapeHTML(opt.label)}
                            </option>
                        `).join('')}
                    </select>
                </div>
                ` : ''}
                <button type="button" class="btn-remove-row" data-index="${idx}">&times;</button>
            </div>
        `).join(''));

        this.bindAutocompleteEvents();
    }

    bindAutocompleteEvents() {
        if (!this.cropAreaList) return;

        const searchInputs = this.cropAreaList.querySelectorAll('.crop-search-input');

        searchInputs.forEach((input) => {
            input.addEventListener('input', (e) => {
                const idx = parseInt(e.target.dataset.index, 10);
                const value = e.target.value.trim().toLowerCase();
                const autocompleteList = document.getElementById(`autocomplete-${idx}`);

                this.tempCropAreas[idx].name = e.target.value;
                this.tempCropAreas[idx].code = '';

                if (value.length > 0 && typeof CROP_DATA !== 'undefined') {
                    const matches = CROP_DATA.filter(crop =>
                        crop.name.toLowerCase().includes(value)
                    ).slice(0, 10);

                    if (matches.length > 0) {
                        autocompleteList.innerHTML = '';
                        matches.forEach(crop => {
                            const li = document.createElement('li');
                            li.dataset.code = crop.code || '';
                            li.dataset.name = crop.name || '';
                            li.textContent = `${crop.name} (${crop.category})`;
                            autocompleteList.appendChild(li);
                        });
                        // 모달 내부 → overflow:hidden 회피를 위해 fixed 포지션으로 좌표 계산
                        const rect = e.target.getBoundingClientRect();
                        autocompleteList.style.position = 'fixed';
                        autocompleteList.style.top = `${rect.bottom + 2}px`;
                        autocompleteList.style.left = `${rect.left}px`;
                        autocompleteList.style.width = `${rect.width}px`;
                        autocompleteList.style.right = 'auto';
                        autocompleteList.classList.add('show');
                    } else {
                        autocompleteList.classList.remove('show');
                    }
                } else {
                    autocompleteList.classList.remove('show');
                }
            });

            input.addEventListener('blur', () => {
                setTimeout(() => {
                    const idx = parseInt(input.dataset.index, 10);
                    const autocompleteList = document.getElementById(`autocomplete-${idx}`);
                    if (autocompleteList) autocompleteList.classList.remove('show');
                }, 200);
            });
        });

        const autocompleteLists = this.cropAreaList.querySelectorAll('.crop-autocomplete-list');
        autocompleteLists.forEach(list => {
            list.addEventListener('click', (e) => {
                if (e.target.tagName === 'LI') {
                    const idx = parseInt(list.id.replace('autocomplete-', ''));
                    const name = e.target.dataset.name;
                    const code = e.target.dataset.code;
                    this.tempCropAreas[idx].name = name;
                    this.tempCropAreas[idx].code = code;
                    const input = this.cropAreaList.querySelector(`.crop-search-input[data-index="${idx}"]`);
                    input.value = name;
                    list.classList.remove('show');
                    const areaInput = this.cropAreaList.querySelector(`.area-input[data-index="${idx}"]`);
                    if (areaInput) areaInput.focus();
                }
            });
        });

        this.cropAreaList.querySelectorAll('.area-input').forEach(input => {
            input.addEventListener('input', (e) => {
                const idx = parseInt(e.target.dataset.index, 10);
                this.tempCropAreas[idx].area = e.target.value;
            });
        });

        this.cropAreaList.querySelectorAll('.area-unit-modal-select').forEach((select) => {
            select.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.index, 10);
                this.tempCropAreas[index].unit = e.target.value;
            });
        });

        this.cropAreaList.querySelectorAll('.sublot-select').forEach(select => {
            select.addEventListener('change', (e) => {
                const idx = parseInt(e.target.dataset.index, 10);
                this.tempCropAreas[idx].subLotTarget = e.target.value;
            });
        });

        this.cropAreaList.querySelectorAll('.btn-remove-row').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const idx = parseInt(e.target.dataset.index, 10);
                if (this.tempCropAreas.length > 1) {
                    this.tempCropAreas.splice(idx, 1);
                    this.renderCropAreaModal();
                }
            });
        });

        this.cropAreaList.querySelectorAll('.area-unit-modal-toggle .unit-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const toggle = e.target.closest('.area-unit-modal-toggle');
                const value = e.target.dataset.value;
                toggle.querySelectorAll('.unit-btn').forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');
                toggle.dataset.unit = value;
            });
        });
    }

    // ========================================
    // 하위 지번 작물 추가 모달
    // ========================================

    openSubLotCropModal(parcelId, subLotIndex) {
        this.currentSubLotParcelId = parcelId;
        this.currentSubLotIndex = subLotIndex;

        const parcel = this.parcels.find(p => p.id === parcelId);
        const subLot = parcel.subLots[subLotIndex];

        this.tempCropAreas = subLot.crops && subLot.crops.length > 0
            ? subLot.crops.map(c => ({ ...c }))
            : [{ name: '', area: '', code: '' }];

        this.renderCropAreaModal();
        if (this.cropAreaModal) this.cropAreaModal.classList.remove('hidden');
    }

    confirmCropArea() {
        // ⚠️ 단위 토글의 DOM id는 **필터 전** 인덱스로 렌더된다(`renderCropAreaModal`).
        //    예전에는 필터 **후** 인덱스로 읽어서, 중간 행이 걸러지면 뒤 작물이
        //    **앞 행의 토글**을 읽었다 — '평'이 조용히 ㎡로 바뀌었다.
        //    상위 모달이 하위필지 작물까지 편집하게 되면서 이 경로가 실사용이 됐다.
        // `c.name`은 외부 유입(레거시 JSON·Firestore) 시 없을 수 있어 옵셔널로 방어한다.
        //
        // ⚠️ 판정 기준이 `name && area`가 아니라 **`name`만**이다.
        //    이 필터의 목적은 빈 서식 행(`{name:'', area:'', code:''}`)을 버리는 것이지
        //    담당자가 입력한 작물을 지우는 것이 아니다. 상위 모달이 하위필지 작물까지
        //    편집하게 되면서(SAMPL-1-161), 면적이 아직 빈 하위필지 작물이
        //    **모달을 열고 확인만 눌러도 삭제**됐다 — `distributeCrops`가 먼저
        //    `lot.crops = []`로 비우므로 복구 지점도 없다 (적대적 검증 실측).
        //    `area: 0`(숫자)도 falsy라 같이 사라졌다.
        //    이름이 있으면 사용자가 입력한 자료다. 면적 없는 작물은 면적 합산에서 0으로
        //    잡히고 개수에는 포함된다 — `renderParcelSummary`도 같은 기준(이름)으로 통일했다.
        const validCrops = this.tempCropAreas
            .map((crop, idx) => ({ crop, idx }))
            .filter(({ crop }) => crop && crop.name?.trim())
            .map(({ crop, idx }) => {
                const unitToggle = document.getElementById(`area-unit-modal-${idx}`);
                const unit = unitToggle ? unitToggle.dataset.unit : (crop.unit || 'm2');
                return { ...crop, unit: unit };
            });

        if (this.currentSubLotParcelId && this.currentSubLotIndex !== null) {
            const parcel = this.parcels.find(p => p.id === this.currentSubLotParcelId);
            if (parcel.subLots[this.currentSubLotIndex]) {
                if (typeof parcel.subLots[this.currentSubLotIndex] === 'string') {
                    const lotAddress = parcel.subLots[this.currentSubLotIndex];
                    parcel.subLots[this.currentSubLotIndex] = { lotAddress: lotAddress, crops: [] };
                }
                parcel.subLots[this.currentSubLotIndex].crops = validCrops;
            }
            this.updateSubLotsDisplay(this.currentSubLotParcelId);
            this.updateParcelSummary(this.currentSubLotParcelId);
            this.updateParcelsData();
            this.currentSubLotParcelId = null;
            this.currentSubLotIndex = null;
        } else {
            const parcel = this.parcels.find(p => p.id === this.currentParcelIdForCrop);
            // 배정(`subLotTarget`)에 따라 **실제로** 상위/하위필지에 나눠 담는다 (SAMPL-1-161).
            // 예전에는 `parcel.crops`에 통째로 넣고 꼬리표만 붙였는데, 엑셀·목록·흙토람은
            // `subLot.crops`만 읽어서 배정이 반영되지 않았다 — 화면과 내보내기가 달랐다.
            window.SubLotIdentity.distributeCrops(parcel, validCrops);
            // ⚠️ 첫 작물 입력란을 반드시 다시 맞춘다 — 빠뜨리면 스테일 입력이
            //    다음 작물을 덮어쓴다 (`syncFirstCropInputs` 주석 참조).
            this.syncFirstCropInputs(this.currentParcelIdForCrop);
            this.updateCropsAreaDisplay(this.currentParcelIdForCrop);
            this.updateSubLotsDisplay(this.currentParcelIdForCrop);
            this.updateParcelSummary(this.currentParcelIdForCrop);
            this.updateParcelsData();
        }

        this.closeCropAreaModalFn();
    }

    // ========================================
    // 폼 제출 처리
    // ========================================

    /**
     * 등록 직전 **클라우드의 접수번호**를 가져온다 (SAMPL-1-167 = SAMPL-1-166 A안).
     *
     * 등록 시 중복 검사가 localStorage만 보던 탓에, 다른 자리에서 먼저 접수돼 아직
     * 동기화되지 않은 건이 보이지 않았고 같은 번호가 그대로 나갔다.
     * 실제로 담당자 데이터에서 다필지 접수 한 건 분량(328·329·330)이 통째로
     * 두 번 부여된 것이 발견됐다.
     *
     * ⚠️ **등록을 막지 않는다.** 이 앱은 오프라인 우선이다(`CLAUDE.md`).
     *    확인할 수 있을 때 강해지고, 못 할 때는 로컬 검사로 진행한다.
     *    다만 **못 했다는 사실을 조용히 넘기지 않는다** — 호출부가 알린다.
     *
     * @param {string|number} year
     * @param {number} [timeoutMs] 상한. 응답이 없으면 기다리지 않고 포기한다.
     * @returns {Promise<{records: Array<Object>|null, unavailable: boolean, reason: string}>}
     *   `records: null`이면 확인하지 못한 것이다. `unavailable`이 false면
     *   Firebase가 꺼져 있어 **확인할 것이 없는** 정상 상태다.
     */
    /**
     * 접수번호가 이미 쓰이고 있는지 찾는다 (SAMPL-1-168).
     *
     * ⚠️ **수정 경로는 자기 자신을 제외해야 한다.** 기존 접수를 수정할 때
     *    자기 번호를 그대로 다시 쓰는 것은 정상이다. 제외하지 않으면
     *    **아무것도 바꾸지 않은 저장조차 막힌다** — 담당자에게는 앱이 고장난 것과 같다.
     *    이 함수를 쓰는 쪽이 무엇을 제외할지 반드시 정해서 넘긴다.
     *
     * 겹침 판정은 경지구분 1차 범위다 — 채번이 경지구분 단위로 독립이라
     * 다른 경지구분의 같은 번호는 충돌이 아니다.
     *
     * @param {Array<string>} numbersToCheck 부여하려는 번호들 (표기 그대로, 예: '328', 'F5')
     * @param {Array<Object>} pool 검사 대상 레코드 (로컬 + 클라우드)
     * @param {string} landClass1 현재 경지구분 1차
     * @param {{ids?: Array<string|number>, groupId?: string}} [exclude] 자기 제외 대상
     * @returns {Array<string>} 이미 쓰이고 있는 번호들
     */
    findDuplicateReceptionNumbers(numbersToCheck, pool, landClass1, exclude = {}) {
        const list = Array.isArray(pool) ? pool : [];
        const excludeIds = new Set((exclude.ids || []).map(String));
        // groupId가 빈 값이면 제외 기준으로 쓰지 않는다 — 안 그러면 groupId 없는
        // 레코드가 전부 제외돼 검사가 통째로 무력화된다.
        const excludeGroupId = exclude.groupId ? String(exclude.groupId) : null;

        return numbersToCheck.filter(numToCheck => list.some(log => {
            if (!log) return false;
            if ((log.landClass1 || LAND_CLASS1_DEFAULT) !== landClass1) return false;
            if (excludeIds.has(String(log.id))) return false;
            if (excludeGroupId && log.groupId && String(log.groupId) === excludeGroupId) return false;
            // `5-1`은 하위필지·분할이라 기준번호로 비교한다
            const logBaseNumber = (log.receptionNumber || '').split('-')[0];
            return logBaseNumber === numToCheck;
        }));
    }


    /** 저장 루프(_submitFormInner)가 만드는 레코드 수 — 수정에서 늘면 새 레코드다 (SAMPL-1-225) */
    plannedRecordCount() {
        if (this.editingId && !this.editingGroupIds?.length) return 1; // 단건 수정은 그 레코드 한 건만 갱신한다
        return this.parcels.filter(p => p.lotAddress.trim()).reduce((n, parcel) => {
            const crops = parcel.crops.filter(c => c.name?.trim());
            return n + (crops.length > 1 && !window.SubLotIdentity.hasUsableSubLots(parcel) ? crops.length : 1);
        }, 0);
    }

    async submitForm() {
        // 이중 제출은 같은 번호 두 건을 만든다(SAMPL-1-167). 가드는 runGuardedSubmit 하나가 소유한다 (SAMPL-1-193)
        // 다시 연 화면의 저장이 이전 저장(멈추기를 기다리는 중)에 막히면 조용히 버리지 않고 알린다
        if (this._submitting && this._submitSession !== (this._formSession || 0)) {
            this.showToast('이전 저장이 아직 끝나지 않았습니다. 잠시 뒤 다시 저장하세요.', 'warning');
            return;
        }
        return this.runGuardedSubmit(() => {
            this._submitSession = this._formSession || 0;
            return this._submitFormInner();
        });
    }

    /**
     * 후보 선택을 기다린 뒤 접수번호를 로컬 최신 목록으로 다시 본다(§1.6.1). 클라우드는 다시 묻지 않는다.
     * 자동 재부여하지 않는다 — 마스터 쓰기 전에 중단하고 폼을 둔다.
     * @param {Array<string>} numbers @param {string} landClass1 @param {{ids?: Array<string|number>, groupId?: string}} [exclude]
     * @returns {{ ok: true } | { ok: false, reason: string, message: string }}
     */
    recheckReceptionNumbers(numbers, landClass1, exclude = {}) {
        const dup = this.findDuplicateReceptionNumbers(numbers, this.sampleLogs, landClass1, exclude);
        if (dup.length === 0) return { ok: true };
        return { ok: false, reason: 'reception-duplicate',
            message: `기다리는 동안 접수번호 ${dup.join(', ')}이(가) 다른 접수에 쓰였습니다. 다른 번호로 바꿔 주세요.` };
    }

    async _submitFormInner() {
        const validParcels = this.parcels.filter(p => p.lotAddress.trim());
        if (validParcels.length === 0) {
            this.showToast('최소 1개의 필지 주소를 입력해주세요.', 'warning');
            return;
        }
        if (!this.applyFirstCropInputs(validParcels)) return;

        const formData = new FormData(this.form);

        // 한 시료 묶음 (SAMPL-1-200) — 아무것도 바꾸기 전에 검사한다. 단건 수정은 묶음을 고르지 않는다.
        if (!this.editingId && !this.checkBundleSelection(validParcels)) return;
        const bundleNos = this.bundleNosFor(validParcels);

        // 그룹 수정 모드인 경우
        if (this.editingGroupIds && this.editingGroupIds.length > 0) {
            const baseReceptionNumber = formData.get('receptionNumber');
            const isFillNumber = baseReceptionNumber.startsWith('F');
            const baseNumber = isFillNumber
                ? parseInt(baseReceptionNumber.replace('F', ''), 10) || 1
                : parseInt(baseReceptionNumber, 10) || 1;

            const commonData = {
                ...this.collectCommonFormData(formData),
                subCategory: formData.get('subCategory') || '-',
                landClass1: formData.get('landClass1') || LAND_CLASS1_DEFAULT,
                receptionMethod: formData.get('receptionMethod') || '-',
                updatedAt: new Date().toISOString()
            };

            // editingGroupIds(순서 보존) 기준으로 기존 그룹 레코드 복원 — id/createdAt 위치 매핑 유지
            const oldGroupLogs = this.editingGroupIds
                .map(eid => this.sampleLogs.find(l => String(l.id) === String(eid)))
                .filter(Boolean);

            // 대상이 전부 사라졌으면(편집 중 연도 변경·다중 창 동기화 등) 중단한다 (SAMPL-1-148).
            // 그냥 진행하면 groupId=undefined 레코드가 생기고, 아래 filter가
            // groupId 없는 레코드를 전부 배열에서 떨어뜨려 saveLogs가 축소본을 기록한다.
            // 게다가 성공 토스트까지 떠서 사용자가 실패를 인지할 수 없다.
            if (oldGroupLogs.length === 0) {
                this.notifyEditTargetMissing('submitForm(group)', { editingGroupIds: this.editingGroupIds });
                return;
            }

            const groupId = oldGroupLogs[0]?.groupId;
            // 스냅샷은 첫 await 전에. 그룹 집합은 지금 목록 기준 — 편집을 연 뒤 붙은 멤버까지 넣어야
            // 대기와 무관한 차이로 매번 중단되지 않는다(적용은 지금처럼 그 멤버도 갈아 끼운다)
            const groupMembers = groupId ? this.sampleLogs.filter(l => l.groupId === groupId) : oldGroupLogs;
            const snap = this.captureSaveSnapshot('group-edit', groupMembers, oldGroupLogs[0].id, groupId || null);
            snap.formSession = this._formSession || 0;
            const editNumbersToCheck = validParcels.map((_, index) => {
                const num = baseNumber + index;
                return isFillNumber ? `F${num}` : String(num);
            });
            const editingIdsNow = [...this.editingGroupIds];

            // 🚨 **수정 경로에는 중복 검사가 아예 없었다** (SAMPL-1-168).
            //    클라우드는커녕 같은 기기의 로컬 레코드와 겹쳐도 조용히 저장됐다.
            //    접수번호는 분석결과 매칭 키라, 겹치면 어느 시료의 결과인지 확정할 수 없다.
            //
            //    ⚠️ 검사는 **아직 아무것도 바꾸기 전에** 한다. 아래 `filter`가
            //       기존 그룹 레코드를 지우므로, 그 뒤에 두면 막고 돌아갈 때
            //       담당자의 접수가 사라진 채로 남는다.
            {
                const yearStorageKey = this.getStorageKey(this.selectedYear);
                const localLogs = SampleUtils.safeParseJSON(yearStorageKey, []);

                // 등록과 같은 규칙: 확인할 수 있으면 강해지고, 못 하면 막지 않는다
                const cloud = await this.fetchCloudReceptionRecords(this.selectedYear);
                if (this.staleSave(snap)) return;
                if (cloud.unavailable) {
                    this.showToast(
                        '클라우드를 확인하지 못했습니다 — 이 컴퓨터의 기록만으로 접수번호를 검사합니다. ' +
                        '다른 자리에서 같은 번호를 쓰고 있을 수 있습니다.',
                        'warning'
                    );
                }
                const editPool = cloud.records ? [...localLogs, ...cloud.records] : localLogs;

                // ⚠️ **자기 그룹은 제외한다.** 제외하지 않으면 번호를 그대로 둔 채
                //    이름만 고치는 저장조차 "이미 존재합니다"로 막힌다.
                //    id와 groupId **둘 다** 본다 — 다른 자리에서 이 그룹에 필지가
                //    추가됐다면 그 레코드는 `editingGroupIds`에 없지만 같은 그룹이다.
                const editDuplicates = this.findDuplicateReceptionNumbers(
                    editNumbersToCheck,
                    editPool,
                    commonData.landClass1,
                    { ids: editingIdsNow, groupId }
                );

                // ⚠️ 신규 등록과 달리 **자동으로 다른 번호를 부여하지 않는다.**
                //    이미 접수된 건의 번호를 말없이 바꾸면 분석결과 매칭 키가 어긋난다
                //    (라벨·흙토람 내보내기·대장 출력도 이 번호를 쓴다).
                //    무엇을 쓸지는 담당자가 정해야 한다.
                if (editDuplicates.length > 0) {
                    this.showToast(
                        `접수번호 ${editDuplicates.join(', ')}이(가) 이미 다른 접수에 쓰이고 있습니다. ` +
                        '다른 번호로 바꿔 주세요.',
                        'warning'
                    );
                    return;
                }
            }

            // 새 레코드는 목록 밖에서 만든다 — 선택을 기다리는 동안·취소 때 목록이 그대로여야 한다 (SAMPL-1-193 §4.1)
            const newLogs = [];
            // 🚨 옛 레코드는 **카드가 연 레코드(`origLogIds`)로만** 짝짓는다 (SAMPL-1-201).
            //    순서·위치로 짝지으면 앞 지번을 지울 때 뒤 지번이 앞 지번의 레코드를 물려받는다 —
            //    `buildSoilLogRecord`가 `...existingLog`를 펼치므로 id·우편발송일자·완료가,
            //    결과는 id 키라 검정결과까지 **다른 지번에 붙는다**(폼에 없는 필드라 화면에서 안 보인다).
            //    카드가 없는 레코드(새로 더한 카드)는 새 id를 받고, 짝이 없는 옛 레코드만 삭제 대상이다.
            // 되살린 묶음 번호는 예전 id를 잇고, 새 묶음만 새 id를 받는다
            // 지번이 1개만 남으면 묶음을 고를 수 없고 묶음 구실도 못 한다 — 남은 레코드가 이은 id를
            // 아래에서 ''로 풀어 클라우드의 옛 id도 지운다. 단 그 id가 이 접수 밖에도 있으면
            // (가져오기·옛 자료) 이 접수가 묶음 전체가 아니므로 잇는다. 판단은 id마다 따로 한다.
            const SB = window.SampleBundle;
            const bundleSelectable = this.isBundleSelectable();
            const inGroup = new Set(oldGroupLogs.map(l => String(l.id)));
            const outsideBundles = new Set(this.sampleLogs
                .filter(o => !inGroup.has(String(o.id)))
                .map(o => SB.bundleIdOf(o))
                .filter(Boolean));
            const bundleIds = bundleSelectable
                ? SB.resolveBundleIds(bundleNos, this.editingBundleIdsByNo, () => crypto.randomUUID())
                : validParcels.map(() => undefined);
            const tagKey = window.SoilLogRecord.ORIG_LOG_KEY;
            const oldById = new Map(oldGroupLogs.map(l => [String(l.id), l]));
            const claimed = new Set();
            /** 카드의 새 레코드 자리(slots)마다 옛 레코드 — 다른 카드가 이미 쓴 레코드는 후보가 아니다 */
            const matchCard = (parcel, slots) => {
                const cardLogs = (parcel.origLogIds || [])
                    .map(id => oldById.get(String(id)))
                    .filter(l => l && !claimed.has(l));
                const picked = window.SoilLogRecord.matchCardRecords(cardLogs, slots);
                picked.forEach(l => { if (l) claimed.add(l); });
                return picked;
            };
            validParcels.forEach((parcel, index) => {
                const num = baseNumber + index;
                const validCrops = parcel.crops.filter(c => c.name?.trim());
                // 🚨 하위필지가 있으면 **분할하지 않는다** (SAMPL-1-161).
                //    분할모드는 `buildSoilLogRecord`에서 `subLots: isSplit ? []`로
                //    하위필지를 통째로 버리는데, 배정이 실제 이동이 된 뒤로는
                //    그 안에 담당자가 입력한 작물이 들어 있다 — 저장하는 순간 소멸했다
                //    (실측: 작물 2개 + 하위필지 1개 등록 → 하위필지 작물이 사라짐).
                //    게다가 두 기능이 같은 `-N` 번호 공간을 다툰다:
                //      분할모드 = 한 지번에 작물 여럿 → `321`, `321-1`
                //      하위필지 = 한 접수에 지번 여럿 → `321-1`, `321-2`
                //    둘이 동시에 일어나면 같은 번호가 두 가지를 뜻하게 된다.
                //
                //    ⚠️ **채번 규칙 변경이며, 담당자 확인을 받은 결정이다** (2026-08-20).
                //       하위필지가 있는 필지는 작물이 몇 개든 접수번호를 1개만 받고,
                //       작물은 한 행에 함께 표시된다. `-1`, `-2`는 하위 지번이 쓴다.
                //
                //         321     내성리 100      고추, 배추
                //         321-1   내성리 100-1    마늘
                //         321-2   내성리 100-2    무
                //
                //       접수번호는 분석결과 매칭 키이므로(`soil-result-importer.js`)
                //       이 규칙을 바꾸려면 다시 확인을 받아야 한다.
                //       확인 대화상자에 합쳐지는 사유를 표시한다.
                const useSubNumbers = validCrops.length > 1 && !window.SubLotIdentity.hasUsableSubLots(parcel);

                if (useSubNumbers) {
                    // 첫 작물은 기본번호, 두 번째부터 -1, -2
                    // 하위필지(subLots)는 작물별로 복제하지 않음
                    const picked = matchCard(parcel, validCrops.map((c, i) => ({ cropNo: i + 1, tags: [c[tagKey]] })));
                    validCrops.forEach((crop, cropIndex) => {
                        const baseNum = isFillNumber ? `F${num}` : String(num);
                        const receptionNumber = cropIndex === 0 ? baseNum : `${baseNum}-${cropIndex}`;
                        const existingLog = picked[cropIndex];
                        newLogs.push(window.SoilLogRecord.buildSoilLogRecord(parcel, {
                            receptionNumber,
                            commonData,
                            groupId,
                            sampleBundleId: bundleIds[index],
                            index,
                            totalParcels: validParcels.length,
                            crop,
                            cropIndex,
                            isGroupEdit: true,
                            existingLog
                        }));
                    });
                } else {
                    const receptionNumber = isFillNumber ? `F${num}` : String(num);
                    const existingLog = matchCard(parcel, [{ cropNo: 0, tags: validCrops.map(c => c[tagKey]) }])[0];
                    newLogs.push(window.SoilLogRecord.buildSoilLogRecord(parcel, {
                        receptionNumber,
                        commonData,
                        groupId,
                        sampleBundleId: bundleIds[index],
                        index,
                        totalParcels: validParcels.length,
                        isGroupEdit: true,
                        existingLog
                    }));
                }
            });

            newLogs.forEach(log => {
                delete log.addressVerified; // 주소 편집 시 검증 초기화
                if (!bundleSelectable && !outsideBundles.has(SB.bundleIdOf(log))) log.sampleBundleId = '';
            });
            // 흙토람 결과를 어디로 옮길지 먼저 정하고 행 키 표시를 뗀다 (SAMPL-1-202)
            const rekey = await this.planResultRekey(oldGroupLogs, newLogs);
            if (this.staleSave(snap)) return;
            const taggedLogs = newLogs.slice();   // 농가 선택 뒤 다시 계산할 때 쓴다 (recheckResultLoss)
            newLogs.splice(0, newLogs.length, ...newLogs.map(l => window.SoilResultRekey.stripRowTags(l)));
            const newIds = new Set(newLogs.map(l => l.id));
            const removedIds = oldGroupLogs.filter(l => !newIds.has(l.id)).map(l => l.id);

            // SAMPL-1-82: 빈 필지주소/빈 작물명이 필터(validParcels·validCrops)되면 해당 멤버가
            // removedIds에 포함돼 조용히 삭제된다. 삭제 전 사용자에게 확인 — 취소 시 원본 복원.
            //
            // ⚠️ 사유를 **한 가지로 단정하지 않는다.** 예전 문구는 "빈 필지 주소 또는 빈 작물명이
            //    있으면"이라고만 말했는데, 하위필지가 생겨 작물별 번호가 하나로 합쳐질 때도
            //    삭제가 일어난다. 빈 값이 하나도 없는 화면에서 그 문구를 보면 담당자는
            //    "해당 없네" 하고 확인을 누른다 — 확인 대화상자가 가드 구실을 못 했다
            //    (적대적 검증 지적). 실제 사유를 함께 보여준다.
            const mergedBySubLot = validParcels.some(p =>
                p.crops.filter(c => c.name?.trim()).length > 1
                && window.SubLotIdentity.hasUsableSubLots(p));
            const removeReason = mergedBySubLot
                ? '하위필지가 있는 필지는 작물별로 번호를 나누지 않고 1건으로 접수합니다.'
                : '빈 필지 주소 또는 빈 작물명이 있으면 해당 항목이 제외됩니다.';
            if (removedIds.length > 0 &&
                !confirm(`기존 ${oldGroupLogs.length}건 중 ${removedIds.length}건이 삭제됩니다. (${removeReason}) 계속하시겠습니까?`)) {
                return; // 목록을 건드리기 전이라 되돌릴 것이 없다
            }
            if (!this.confirmResultLoss(rekey)) return;
            // 농가 선택은 취소할 수 있는 확인 뒤에 (SAMPL-1-190). await 뒤에는 commit까지 동기
            const prepared = await this.linkFarmerRecordsInteractive(newLogs, oldGroupLogs);
            if (this.staleSave(snap)) return;
            if (!prepared) return; // 접수 화면으로 돌아가기 — 폼·편집 상태 그대로
            const rekeyNow = await this.recheckResultLoss(rekey, oldGroupLogs, taggedLogs);
            if (this.staleSave(snap)) return;
            if (!rekeyNow) return;
            let linkedLogs = newLogs;
            const doneMoving = this.markResultMoving(rekeyNow);
            let saved;
            try {
                saved = this.commitFarmerSave(prepared, snap, (records) => {
                    linkedLogs = records;
                    const oldIds = new Set(snap.memberIds);
                    this.sampleLogs = this.sampleLogs.filter(l => !oldIds.has(String(l.id)));
                    this.sampleLogs.push(...records);
                }, removedIds,
                () => this.recheckReceptionNumbers(editNumbersToCheck, commonData.landClass1, { ids: editingIdsNow, groupId }));
            } catch (e) { doneMoving(); throw e; }
            if (!saved) { doneMoving(); return; }
            try { await this.applyResultRekey(rekeyNow); } finally { doneMoving(); }
            this.filterAndRenderLogs();
            this.validateAndMarkLogs(linkedLogs).catch(err => // 그룹 수정 후 재검증 (백그라운드)
                (window.logger?.error || console.error)('VWORLD 재검증 오류:', err)
            );
            if (this.formReopened(snap, `${linkedLogs.length}건의 시료가 수정되었습니다.`)) return;
            this.cancelEditMode();
            this.showToast(`${linkedLogs.length}건의 시료가 수정되었습니다.`, 'success');
            this.switchView('list');
            return;
        }

        // 수정 모드인 경우
        if (this.editingId) {
            // String 정규화: 숫자형 id 레코드에서도 조회되도록 (SAMPL-1-147)
            const logIndex = this.sampleLogs.findIndex(l => String(l.id) === String(this.editingId));
            if (logIndex === -1) {
                this.notifyEditTargetMissing('submitForm');
                return;
            }

            const existingLog = this.sampleLogs[logIndex];
            const editId = String(existingLog.id);
            // 한 행짜리 그룹일 때만 그룹 집합을 본다 — 이미 여럿이면 이 저장은 그 행 하나만 바꾼다
            const soleGroupId = existingLog.groupId
                && this.sampleLogs.filter(l => l.groupId === existingLog.groupId).length === 1 ? existingLog.groupId : null;
            const snap = this.captureSaveSnapshot('edit', [existingLog], editId, soleGroupId);
            snap.formSession = this._formSession || 0;
            const editedNumber = String(formData.get('receptionNumber') || '').trim();
            const editedLandClass1 = formData.get('landClass1') || existingLog.landClass1 || LAND_CLASS1_DEFAULT;
            const numberExclude = { ids: [editId], groupId: existingLog.groupId };

            // 🚨 **단일 수정도 접수번호를 폼에서 다시 읽는다** (아래 `receptionNumber:` 참조).
            //    `collectCommonFormData`에 번호가 없다는 이유로 "단일 수정은 번호를 못 바꾼다"고
            //    판단했는데 **틀렸다** — 독립 리뷰가 잡았다. 그룹과 똑같이 검사해야 한다.
            {
                if (editedNumber) {
                    const yearStorageKey = this.getStorageKey(this.selectedYear);
                    const localLogs = SampleUtils.safeParseJSON(yearStorageKey, []);
                    const cloud = await this.fetchCloudReceptionRecords(this.selectedYear);
                    if (this.staleSave(snap)) return;
                    if (cloud.unavailable) {
                        this.showToast(
                            '클라우드를 확인하지 못했습니다 — 이 컴퓨터의 기록만으로 접수번호를 검사합니다. ' +
                            '다른 자리에서 같은 번호를 쓰고 있을 수 있습니다.',
                            'warning'
                        );
                    }
                    const editPool = cloud.records ? [...localLogs, ...cloud.records] : localLogs;

                    // `5-1`(하위필지·분할)로 열렸을 수 있으므로 **기준번호로 맞춰** 비교한다.
                    // 풀 쪽도 기준번호로 보므로 한쪽만 원문이면 겹침을 통째로 놓친다.
                    const editedBase = editedNumber.split('-')[0];
                    const dup = this.findDuplicateReceptionNumbers([editedBase], editPool, editedLandClass1, numberExclude);
                    if (dup.length > 0) {
                        // 그룹과 같은 이유로 자동 재부여하지 않는다 — 이미 접수된 건의
                        // 번호를 말없이 바꾸면 분석결과 매칭 키가 어긋난다.
                        this.showToast(
                            `접수번호 ${editedNumber}이(가) 이미 다른 접수에 쓰이고 있습니다. 다른 번호로 바꿔 주세요.`,
                            'warning'
                        );
                        return;
                    }
                }
            }

            const firstParcelCategory = validParcels[0]?.category;
            const firstParcelPurpose = validParcels[0]?.purpose;
            const mainSubCategory = formData.get('subCategory') || '-';
            const effectiveSubCategory = firstParcelCategory || mainSubCategory;
            const effectivePurpose = firstParcelPurpose || formData.get('purpose');

            let updatedLog = {
                ...existingLog,
                ...this.collectCommonFormData(formData),
                receptionNumber: formData.get('receptionNumber'),
                subCategory: effectiveSubCategory,
                purpose: effectivePurpose,
                landClass1: formData.get('landClass1') || existingLog.landClass1 || LAND_CLASS1_DEFAULT,
                receptionMethod: formData.get('receptionMethod') || '-',
                parcels: validParcels.map(p => ({
                    id: p.id || crypto.randomUUID(),
                    lotAddress: p.lotAddress,
                    isMountain: p.isMountain || false,
                    subLots: [...p.subLots],
                    crops: p.crops.map(c => ({ ...c })),
                    category: p.category || '',
                    purpose: p.purpose || '',
                    note: p.note || ''
                })),
                updatedAt: new Date().toISOString()
            };

            if (validParcels.length > 0) {
                const firstParcel = validParcels[0];
                updatedLog.lotAddress = firstParcel.lotAddress;
                updatedLog.area = window.SoilLogRecord.totalAreaM2(firstParcel.crops).toString();
                updatedLog.cropsDisplay = firstParcel.crops.map(c => c.name).join(', ') || '-';
            }

            delete updatedLog.addressVerified; // 주소 편집 시 검증 초기화 (초안에만)
            const rekey = await this.planResultRekey([existingLog], [updatedLog]);
            if (this.staleSave(snap)) return;
            const taggedLog = updatedLog;
            updatedLog = window.SoilResultRekey.stripRowTags(updatedLog);
            if (!this.confirmResultLoss(rekey)) return;
            const prepared = await this.linkFarmerRecordsInteractive([updatedLog], [existingLog]);
            if (this.staleSave(snap)) return;
            if (!prepared) return;
            const rekeyNow = await this.recheckResultLoss(rekey, [existingLog], [taggedLog]);
            if (this.staleSave(snap)) return;
            if (!rekeyNow) return;
            let linkedLog = updatedLog;
            const doneMoving = this.markResultMoving(rekeyNow);
            let saved;
            try {
                saved = this.commitFarmerSave(prepared, snap, (records) => {
                    linkedLog = records[0];
                    // 대기 중 목록이 바뀌었을 수 있다 — 캡처한 logIndex가 아니라 ID로 다시 찾는다
                    const i = this.sampleLogs.findIndex(l => String(l.id) === editId);
                    this.sampleLogs[i] = linkedLog;
                }, [],
                () => editedNumber
                    ? this.recheckReceptionNumbers([editedNumber.split('-')[0]], editedLandClass1, numberExclude)
                    : { ok: true });
            } catch (e) { doneMoving(); throw e; }
            if (!saved) { doneMoving(); return; }
            try { await this.applyResultRekey(rekeyNow); } finally { doneMoving(); }
            this.filterAndRenderLogs();
            this.validateAndMarkLogs([linkedLog]).catch(err => // 편집 후 재검증 (백그라운드)
                (window.logger?.error || console.error)('VWORLD 재검증 오류:', err)
            );
            if (this.formReopened(snap, '수정이 완료되었습니다.')) return;
            this.cancelEditMode();
            this.showToast('수정이 완료되었습니다.', 'success');
            this.switchView('list');
            return;
        }

        // 신규 등록 모드
        const baseReceptionNumber = formData.get('receptionNumber');
        const isFillNumber = baseReceptionNumber.startsWith('F');
        const baseNumber = isFillNumber
            ? parseInt(baseReceptionNumber.replace('F', ''), 10) || 1
            : parseInt(baseReceptionNumber, 10) || 1;

        const numbersToCheck = validParcels.map((_, index) => {
            const num = baseNumber + index;
            return isFillNumber ? `F${num}` : String(num);
        });

        const snap = this.captureSaveSnapshot('new');
        const yearStorageKey = this.getStorageKey(this.selectedYear);
        const localText = localStorage.getItem(yearStorageKey);
        const localLogs = window.YearBucketMerge.parseStored(localText) ?? [];

        // ⚠️ **로컬만 보면 다른 자리의 접수를 놓친다** (SAMPL-1-167 = SAMPL-1-166 A안).
        //    담당자 데이터에서 다필지 접수 한 건 분량(328·329·330)이 통째로 두 번
        //    부여된 것이 그렇게 일어났다. 등록 직전에 클라우드도 확인한다.
        //
        //    확인하지 못해도 **등록은 막지 않는다**(오프라인 우선). 대신 알린다.
        const cloud = await this.fetchCloudReceptionRecords(this.selectedYear);
        if (cloud.unavailable) {
            this.showToast(
                '클라우드를 확인하지 못했습니다 — 이 컴퓨터의 기록만으로 접수번호를 검사합니다. ' +
                '다른 자리에서 같은 번호를 쓰고 있을 수 있습니다.',
                'warning'
            );
        }
        // 번호 검사 풀은 **로컬 + 클라우드**다. id가 겹치면 한쪽만 남기면 되지만,
        // 여기서는 번호만 보므로 그냥 합쳐도 판정이 달라지지 않는다.
        const latestLogs = cloud.records ? [...localLogs, ...cloud.records] : localLogs;

        // 접수번호는 경지구분 1차별 독립 시퀀스이므로 중복 검사도 현재 경지구분 범위로 한정
        const currentLandClass1 = this.getCurrentLandClass1();
        // 신규 등록이므로 제외할 자기 자신이 없다 (SAMPL-1-168에서 공통 함수로 뽑음)
        const duplicateNumbers = this.findDuplicateReceptionNumbers(numbersToCheck, latestLogs, currentLandClass1);

        if (duplicateNumbers.length > 0) {
            // ⚠️ 화면에는 **로컬만** 넣는다. 합친 풀을 그대로 넣으면 클라우드 사본이
            //    목록에 겹쳐 보인다 — 이 화면은 저장소의 거울이어야 한다.
            this.sampleLogs = localLogs;
            // 기준은 메모리에 넣은 그 목록이다 — 클라우드를 기다린 뒤 다시 읽으면 그 사이 다른 창의 수정이 기준에 섞여 덮인다
            this.markBucketSynced({ stored: localLogs, text: localText });
            this.filterAndRenderLogs();

            // ⚠️ 반면 **재부여 번호는 합친 풀로** 계산해야 한다. 로컬만 보고 고르면
            //    방금 피한 클라우드 번호를 또 집을 수 있다 — 충돌을 옮길 뿐이다.
            //    `computeNextNumber`는 `this.sampleLogs`를 보므로 잠깐 바꿔 쓰고 되돌린다.
            const displayLogs = this.sampleLogs;
            let nextAvailable;
            try {
                this.sampleLogs = latestLogs;
                nextAvailable = isFillNumber
                    ? this.generateNextFillReceptionNumber()
                    : this.generateNextReceptionNumber();
            } finally {
                // ⚠️ **반드시 되돌린다.** 예외가 나면 `sampleLogs`가 로컬+클라우드인 채로
                //    남고, 이후 목록·저장·내보내기가 클라우드 사본을 로컬 데이터로
                //    취급한다 (독립 리뷰 MINOR).
                this.sampleLogs = displayLogs;
            }
            this.receptionNumberInput.value = nextAvailable;
            this.showToast(`접수번호 ${duplicateNumbers.join(', ')}이(가) 이미 존재합니다. ${nextAvailable}번으로 변경되었습니다.`, 'warning');
            return;
        }

        const commonData = {
            ...this.collectCommonFormData(formData),
            subCategory: formData.get('subCategory') || '-',
            landClass1: formData.get('landClass1') || LAND_CLASS1_DEFAULT,
            receptionMethod: formData.get('receptionMethod') || '-',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        const groupId = crypto.randomUUID();
        // 묶음마다 다른 id — 묶음 1의 결과가 묶음 2로 넘어가지 않게 한다 (SAMPL-1-200)
        const bundleIds = window.SampleBundle.resolveBundleIds(bundleNos, new Map(), () => crypto.randomUUID());

        let newLogs = [];
        validParcels.forEach((parcel, index) => {
            const num = baseNumber + index;
            const validCrops = parcel.crops.filter(c => c.name?.trim());
            // 하위필지가 있으면 분할하지 않는다 — 위 그룹수정 분기의 주석 참조 (SAMPL-1-161)
            const useSubNumbers = validCrops.length > 1 && !window.SubLotIdentity.hasUsableSubLots(parcel);

            if (useSubNumbers) {
                // 한 필지에 작물이 여러 개: 321, 321-1, 321-2 형태
                // 첫 작물은 기본번호, 두 번째부터 -1, -2
                // 하위필지(subLots)는 작물별로 복제하지 않음 (필지 단위이므로)
                validCrops.forEach((crop, cropIndex) => {
                    const baseNum = isFillNumber ? `F${num}` : String(num);
                    const receptionNumber = cropIndex === 0 ? baseNum : `${baseNum}-${cropIndex}`;
                    newLogs.push(window.SoilLogRecord.buildSoilLogRecord(parcel, {
                        receptionNumber,
                        commonData,
                        groupId,
                        sampleBundleId: bundleIds[index],
                        index,
                        totalParcels: validParcels.length,
                        crop,
                        cropIndex,
                        isGroupEdit: false
                    }));
                });
            } else {
                // 작물 1개: 기존처럼 단순 번호
                const receptionNumber = isFillNumber ? `F${num}` : String(num);
                newLogs.push(window.SoilLogRecord.buildSoilLogRecord(parcel, {
                    receptionNumber,
                    commonData,
                    groupId,
                    sampleBundleId: bundleIds[index],
                    index,
                    totalParcels: validParcels.length,
                    isGroupEdit: false
                }));
            }
        });

        const prepared = await this.linkFarmerRecordsInteractive(newLogs);
        if (!prepared) return;
        const saved = this.commitFarmerSave(prepared, snap, (records) => {
            newLogs = records;
            this.sampleLogs.push(...records);
        }, [], () => this.recheckReceptionNumbers(numbersToCheck, currentLandClass1));
        if (!saved) return; // 주소 검증·결과 모달은 로컬 저장 성공 뒤에만
        this.filterAndRenderLogs();
        this.form.reset();
        // yearSelect 복원: form.reset()이 yearSelect를 첫 옵션(2025)으로 되돌리므로 복원
        { const _yearSelect = document.getElementById('yearSelect'); if (_yearSelect && this.selectedYear) _yearSelect.value = this.selectedYear; }
        if (this.dateInput) this.dateInput.value = window.BaseSampleManager.today();
        this.setHeuktoramConsent('N');

        // 주소 필드 초기화
        if (this.addressPostcode) this.addressPostcode.value = '';
        if (this.addressRoad) this.addressRoad.value = '';
        if (this.addressDetail) this.addressDetail.value = '';
        if (this.addressHidden) this.addressHidden.value = '';

        // 필지 초기화
        this.resetBundleState();
        this.parcels = [];
        this.parcelIdCounter = 0;
        if (this.parcelsContainer) this.parcelsContainer.innerHTML = '';
        this.addParcel();

        this.receptionNumberInput.value = this.generateNextReceptionNumber();

        const parcelCount = newLogs.length;
        this.showToast(`${parcelCount}건의 시료가 접수되었습니다.`, 'success');

        // 등록 결과 모달 표시 (검증 중 상태)
        const resultData = {
            ...newLogs[newLogs.length - 1],
            parcels: validParcels.map((p, i) => ({
                // 필지마다 자기 번호 — 하위필지 번호(`5-1`)가 이 번호에서 나온다 (SAMPL-1-203)
                receptionNumber: newLogs.find(l => l.parcelIndex === i + 1)?.receptionNumber || '',
                lotAddress: p.lotAddress,
                isMountain: p.isMountain || false,
                subLots: [...p.subLots],
                crops: p.crops.map(c => ({ ...c })),
                bundleNo: bundleNos[i] || 0
            })),
            bundleLabels: this.bundleLabelsByParcel(newLogs, validParcels.length),
            totalRegistered: parcelCount,
            _newLogIds: newLogs.map(l => l.id)
        };
        this.showRegistrationResult(resultData);
        this.switchView('list');

        // 주소 검증 실행 → 모달에 결과 반영
        this.runVerificationForModal(newLogs);
    }

    // ========================================
    // 수정 모드 관리
    // ========================================

    /**
     * 수정 저장이 흙토람 검정결과(이 PC)를 어디로 옮길지 계산한다 — 쓰지 않는다 (SAMPL-1-202).
     * 결과를 다 읽지 못해도 자리 정리는 한다(지운 작물 결과가 새 작물에 붙지 않게). 대신 확인창이 그 사실을 말한다.
     */
    /**
     * 수정 저장이 기다리는 동안(클라우드 번호 확인·결과 읽기·농가 선택) 수정 화면을 비웠거나 다시 열었는가.
     * 그러면 이 저장은 버린 화면의 값이다 — 레코드가 그대로라 스냅샷 검사로는 못 잡는다.
     */
    staleSave(snap) {
        if ((this._formSession || 0) === snap.formSession) return false;
        this.showToast('수정 화면을 다시 열어 이전 저장을 멈췄습니다. 지금 화면에서 다시 저장하세요.', 'warning');
        return true;
    }

    /** 수정 화면을 비우거나 다시 열 때마다 — 기다리던 이전 저장은 staleSave 에서 멈춘다 */
    bumpFormSession() {
        this._formSession = (this._formSession || 0) + 1;
        if (this._submitting) this.setSubmitBusy(false);   // 새 화면의 저장 버튼은 눌려야 submitForm 이 알릴 수 있다
    }

    /** 결과를 옮기는 동안 수정 화면을 다시 열었으면 저장은 끝났어도 새 화면은 닫지 않는다 */
    formReopened(snap, savedMsg) {
        if ((this._formSession || 0) === snap.formSession) return false;
        this.showToast(savedMsg, 'success');
        return true;
    }

    /** 이 창이 레코드를 읽을 때 있던 결과 이동 기록 — 그 뒤 다른 창이 같은 레코드를 옮겼는지 저장 때 본다 (validateSnapshot) */
    onAfterLoad(data, year) {
        this._seenMoveIds = new Set((window.SoilResultRekey?.readMoves(year) || []).map(e => e.id));
        return super.onAfterLoad(data, year);
    }

    captureSaveSnapshot(mode, oldMembers = [], editId = null, groupId = null) {
        const snap = super.captureSaveSnapshot(mode, oldMembers, editId, groupId);
        if (mode !== 'new') snap.memberFps = Object.fromEntries(oldMembers.map(m => [String(m.id), window.SoilResultRekey.fingerprint(m)]));
        return snap;
    }

    /**
     * 다른 창이 이 창이 읽은 뒤 같은 레코드의 결과를 옮겼고 이 창의 레코드는 그 전 모양이면 멈춘다 —
     * 그대로 저장하면 이미 옮겨진 결과에 같은 이동을 또 해 남은 결과를 지운다 (SAMPL-1-207 MAJOR 1).
     * 저장 버튼을 누르기 전에 다른 창이 저장한 경우라 저장소 지문 대조(storedPrints)로는 못 잡는다.
     */
    validateSnapshot(snap) {
        const v = super.validateSnapshot(snap);
        if (!v.ok || !snap.memberFps) return v;
        const seen = this._seenMoveIds || new Set();
        const fps = snap.memberFps;
        const moved = window.SoilResultRekey.readMoves(this.selectedYear).some(e => !seen.has(e.id) && e.before
            && Object.keys(fps).some(id => Object.prototype.hasOwnProperty.call(e.before, id) && e.after?.[id] !== fps[id]));
        return moved ? this.markStaleTargets(snap.memberIds) : v;
    }

    async planResultRekey(oldLogs, newLogs) {
        const RK = window.SoilResultRekey;
        const seenMoveIds = RK.readMoves(this.selectedYear).map(e => e.id);   // 이 뒤에 다른 창이 옮기면 applyPlan 이 멈춘다
        const { maps, complete } = await RK.readResults(this.selectedYear);
        const plan = RK.planRekey(oldLogs, newLogs, complete ? maps : null,
            { isSibling: (a, b) => window.SampleBundle.isResultSibling(a, b) });
        plan.seenMoveIds = seenMoveIds;
        if (!complete) {
            (window.logger?.warn || console.warn)('[soil] 검정결과 저장소를 다 읽지 못했습니다 — 지워질 결과를 확인할 수 없습니다');
            plan.unknownRows = RK.unclaimedOldRows(oldLogs, plan);
        }
        return plan;
    }

    /**
     * 농가 선택을 기다리는 동안 다른 흙토람 창이 지울 행에 결과를 넣었을 수 있다 — 결과를 다시 읽어 계산하고,
     * 처음 확인 때 없던 손실만 다시 묻는다. 취소면 null. 이동 충돌 검사는 처음 계획의 기록을 기준으로 한다(applyPlan)
     */
    async recheckResultLoss(rekey, oldLogs, taggedNewLogs) {
        const now = await this.planResultRekey(oldLogs, taggedNewLogs);
        now.seenMoveIds = rekey.seenMoveIds;
        const asked = new Set([...(rekey.lost || []), ...(rekey.unknownRows || [])].map(r => r.key));
        const fresh = { ...now, lost: now.lost.filter(r => !asked.has(r.key)),
            unknownRows: now.unknownRows && now.unknownRows.filter(r => !asked.has(r.key)) };
        return this.confirmResultLoss(fresh, '저장을 기다리는 동안 흙토람에 결과가 새로 입력됐습니다. ') ? now : null;
    }

    /** 옮길 곳이 없는 결과가 있으면 저장 전에 묻는다. 취소면 false — 접수·결과 모두 그대로 */
    confirmResultLoss(rekey, prefix = '') {
        if (!rekey) return true;
        const label = (rows) => {
            const list = rows.slice(0, 5).map(r => `${r.display}${r.crop?.name || r.crop ? ` ${r.crop?.name || r.crop}` : ''}`).join(', ');
            return rows.length > 5 ? `${list} 외 ${rows.length - 5}건` : list;
        };
        if (rekey.unknown) {
            if (!rekey.unknownRows || rekey.unknownRows.length === 0) return true;
            return confirm(prefix +
                `이 컴퓨터의 흙토람 검정결과를 읽지 못했습니다. 저장하면 ${label(rekey.unknownRows)}에 입력된 결과가 있었다면 지워집니다. ` +
                '계속하시겠습니까?');
        }
        if (rekey.lost.length === 0) return true;
        return confirm(prefix +
            `흙토람 검정결과가 입력된 ${rekey.lost.length}개 행(${label(rekey.lost)})의 결과가 저장하면 지워집니다. ` +
            '작물을 지웠거나 어느 작물인지 확인할 수 없어 결과를 이어 붙일 자리가 없습니다. ' +
            '(이 컴퓨터에 입력된 결과만 확인합니다.) 계속하시겠습니까?');
    }

    /** 접수 저장이 끝난 뒤 결과를 새 자리로 옮긴다. 실패하면 결과는 예전 자리에 남고 알린다 */
    /** 결과를 옮길 저장이면 접수를 쓰기 전에 흙토람에 알린다 (SoilResultRekey.markMoving) */
    markResultMoving(rekey) {
        if (!rekey || (!rekey.changed && !rekey.reshaped)) return () => {};
        return window.SoilResultRekey.markMoving(this.selectedYear);
    }

    async applyResultRekey(rekey) {
        if (!rekey || (!rekey.changed && !rekey.reshaped)) return;
        const r = await window.SoilResultRekey.applyPlan(rekey, this.selectedYear);
        if (r.moveId) this._seenMoveIds?.add(r.moveId);   // 이 창이 남긴 기록은 다른 창의 이동이 아니다
        if (r.ok && r.backup) {
            this.showToast(r.backup === 'dropped'
                ? '흙토람 검정결과는 옮겼지만 백업 사본을 고치지 못해, 옮긴 행의 백업을 비웠습니다. 저장 공간을 확인하세요.'
                : '흙토람 검정결과는 옮겼지만 백업 사본을 고치지도 비우지도 못했습니다. 백업에는 예전 자리 값이 남아 있으니 저장 공간을 확인하세요.', 'warning');
            return;
        }
        if (r.ok) return;
        if (r.conflict) {
            this.showToast('다른 창에서 이 접수의 흙토람 검정결과를 먼저 옮겨, 이 창은 결과를 옮기지 않았습니다. 흙토람 화면에서 작물별 값을 확인하세요.', 'warning');
            return;
        }
        (window.logger?.error || console.error)('[soil] 검정결과 자리 옮기기 실패:', r.error);
        this.showToast('흙토람 검정결과를 새 자리로 옮기지 못했습니다. 결과는 예전 자리에 그대로 있으니 흙토람 화면에서 작물별 값을 확인하세요.', 'error');
    }

    editSample(id) {
        id = this.idForEdit(id);
        if (id === null) return;
        const logItem = this.findLog(id);
        if (!logItem) {
            this.notifyEditTargetMissing('editSample', { requestedId: id });
            return;
        }

        // groupId가 있고 같은 그룹에 2개 이상의 레코드가 있으면 그룹 수정
        if (logItem.groupId) {
            const groupLogs = this.sampleLogs
                .filter(l => l.groupId === logItem.groupId)
                .sort((a, b) => (a.parcelIndex || 0) - (b.parcelIndex || 0));
            if (groupLogs.length > 1) {
                this.populateFormForGroupEdit(groupLogs);
                return;
            }
        }
        // 단독 레코드는 기존 방식
        this.populateFormForEdit(logItem);
    }

    // 흙토람 선택 동의(SAMPL-1-198) — 신규·그룹 수정·단건 수정의 commonData가 모두 이 경로를 지난다.
    // 'N'도 명시적으로 쓴다: Firestore는 merge:true라 필드를 빼면 클라우드의 'Y'가 남는다.
    collectCommonFormData(formData) {
        return {
            ...super.collectCommonFormData(formData),
            heuktoramOptionalConsent: formData.get('heuktoramOptionalConsent') === 'Y' ? 'Y' : 'N'
        };
    }

    // 'Y'가 아니면 전부 미동의다(필드 없는 기존 레코드 포함). reset마다 불러 이전 접수자의 값을 끊는다.
    setHeuktoramConsent(value) {
        const id = value === 'Y' ? 'heuktoramConsentY' : 'heuktoramConsentN';
        const radio = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
        if (radio) radio.checked = true;
    }

    // 편집 취소 = Base resetForm (공통 골격 + onAfterFormReset)
    cancelEditMode() {
        this.resetForm();
    }

    // Override: 리셋 후 타입 고유 초기화 (구분 옵션 재주입/주소/필지)
    // 공통 골격(form.reset/yearSelect/편집해제/navSubmitBtn/날짜/접수번호)은 Base.resetForm
    onAfterFormReset() {
        this.bumpFormSession();
        const subCatSelect = document.getElementById('subCategory');
        if (subCatSelect) {
            subCatSelect.disabled = false;
            subCatSelect.innerHTML = sanitizeHTML(`
                <option value="">선택하세요</option>
                <option value="논">🌾 논</option>
                <option value="밭">🥬 밭</option>
                <option value="과수">🍎 과수</option>
                <option value="시설">🏠 시설</option>
                <option value="임야">🌲 임야</option>
                <option value="성토">🚜 성토</option>
            `);
            subCatSelect.value = '';
        }

        if (this.landClass1Select) this.landClass1Select.value = LAND_CLASS1_DEFAULT;
        this.setHeuktoramConsent('N');

        if (this.addressPostcode) this.addressPostcode.value = '';
        if (this.addressRoad) this.addressRoad.value = '';
        if (this.addressDetail) this.addressDetail.value = '';
        if (this.addressHidden) this.addressHidden.value = '';

        this.resetBundleState();
        this.parcels = [];
        this.parcelIdCounter = 0;
        if (this.parcelsContainer) this.parcelsContainer.innerHTML = '';
        this.addParcel();
    }

    // Override: 편집 시 폼 뷰 전환 (직접 DOM 토글 + 스크롤, 토스트 없음)
    switchToEditFormView() {
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        document.getElementById('formView').classList.add('active');
        document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
        document.querySelector('.nav-btn[data-view="form"]').classList.add('active');

        setTimeout(() => {
            this.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
    }

    // 폼 복원 폴백 헬퍼는 순수 모듈 window.SoilLogRecord로 위임 (SAMPL-1-119)
    // — resolveParcelCategory / resolveParcelPurpose / cropsFromDisplay

    populateFormForEdit(log) {
        this.bumpFormSession();
        this.editingId = log.id;
        this.editingGroupIds = [];

        // 공통 필드(접수번호/날짜/성명/전화/주소+레거시/수령방법/비고) — Base
        this.populateCommonFields(log);
        this.setHeuktoramConsent(log.heuktoramOptionalConsent);

        const subCategorySelect = document.getElementById('subCategory');
        if (subCategorySelect) {
            subCategorySelect.disabled = false;
            subCategorySelect.innerHTML = sanitizeHTML(`
                <option value="">선택하세요</option>
                <option value="논">🌾 논</option>
                <option value="밭">🥬 밭</option>
                <option value="과수">🍎 과수</option>
                <option value="시설">🏠 시설</option>
                <option value="임야">🌲 임야</option>
                <option value="성토">🚜 성토</option>
            `);
            subCategorySelect.value = log.subCategory || '';
        }

        if (this.purposeSelect) {
            this.purposeSelect.value = log.purpose || '';
        }

        if (this.landClass1Select) {
            this.landClass1Select.value = log.landClass1 || LAND_CLASS1_DEFAULT;
        }

        this.parcels = [];
        this.parcelIdCounter = 0;
        if (this.parcelsContainer) this.parcelsContainer.innerHTML = '';

        if (log.parcels && log.parcels.length > 0) {
            const singleParcel = log.parcels.length === 1;
            log.parcels.forEach((parcel, pi) => {
                const parcelId = `parcel-${this.parcelIdCounter++}`;
                const hasCrops = parcel.crops && parcel.crops.length > 0;
                // crops 폴백은 단일 필지 로그에서만 (cropsDisplay는 로그 전체 요약이므로
                // 다필지 단일 로그에 일괄 적용하면 잘못 분배됨)
                const crops = hasCrops
                    ? parcel.crops.map(c => ({ ...c }))
                    : (singleParcel ? window.SoilLogRecord.cropsFromDisplay(log) : []);
                const newParcel = {
                    id: parcelId,
                    lotAddress: parcel.lotAddress || '',
                    isMountain: parcel.isMountain || false,
                    // ⚠️ **깊은 복사여야 한다.** 얕은 복사면 하위필지 객체가 `sampleLogs`의
                    //    저장 레코드와 **공유**되고, 작물·면적 모달 확정이 그 객체를 제자리에서
                    //    비웠다 다시 채우므로 **취소해도 저장본이 이미 바뀌어 있다**
                    //    (SAMPL-1-161 코드 리뷰 실측). 바로 아래 `crops`는 이미 깊은 복사인데
                    //    `subLots`만 얕았던 비대칭이 원인이었다.
                    subLots: window.SubLotIdentity.cloneSubLots(parcel.subLots),
                    crops,
                    category: window.SoilLogRecord.resolveParcelCategory(parcel.category, log),
                    purpose: window.SoilLogRecord.resolveParcelPurpose(parcel.purpose, log),
                    note: parcel.note || ''
                };
                // 작물마다 흙토람 결과의 원래 행 키를 단다 — 저장 때 결과를 따라 옮긴다 (SAMPL-1-202)
                window.SoilResultRekey.tagFormParcel(newParcel, log, pi);
                this.parcels.push(newParcel);
                this.renderParcelCard(newParcel, this.parcels.length);
            });
        } else {
            this.addParcel();
            if (log.lotAddress) {
                this.parcels[0].lotAddress = log.lotAddress;
                const lotInput = document.querySelector(`.lot-address-input[data-id="${this.parcels[0].id}"]`);
                if (lotInput) lotInput.value = log.lotAddress;
            }
        }

        this.updateParcelsData();
        this.resetBundleState();
        this.refreshBundleUI(); // 단건 수정은 묶음 선택을 숨긴다 — 저장은 기존 sampleBundleId를 그대로 둔다

        this.enterEditModeUI();
    }

    populateFormForGroupEdit(groupLogs) {
        this.bumpFormSession();
        const firstLog = groupLogs[0];

        // 그룹 수정 모드 플래그 (editingGroupIds: 순서 보존 — submitForm에서 id/createdAt 위치 매핑)
        this.editingId = null;
        this.editingGroupIds = groupLogs.map(l => String(l.id));

        // 접수번호 (기본번호만, 서브넘버 -1,-2 제외)
        const baseRecNum = (firstLog.receptionNumber || '').split('-')[0];
        this.receptionNumberInput.value = baseRecNum;
        if (this.dateInput) this.dateInput.value = firstLog.date || '';
        document.getElementById('name').value = firstLog.name || '';
        document.getElementById('phoneNumber').value = firstLog.phoneNumber || '';
        // 그룹 안에서 값이 갈렸으면 하나라도 미동의면 미동의로 연다 — 저장 시 그룹 전체에 퍼지므로 동의를 넓히지 않는다
        this.setHeuktoramConsent(groupLogs.every(l => l.heuktoramOptionalConsent === 'Y') ? 'Y' : 'N');

        // 주소 필드 처리: 개별 저장 필드 우선 사용
        if (this.addressPostcode) this.addressPostcode.value = firstLog.addressPostcode || '';
        if (this.addressRoad) this.addressRoad.value = firstLog.addressRoad || '';
        if (this.addressDetail) this.addressDetail.value = firstLog.addressDetail || '';
        if (this.addressHidden) this.addressHidden.value = firstLog.address || '';

        // addressRoad가 없으면 address에서 파싱 (레거시 데이터 호환)
        this.applyLegacyAddress(firstLog);

        const subCategorySelect = document.getElementById('subCategory');
        if (subCategorySelect) {
            subCategorySelect.disabled = false;
            subCategorySelect.innerHTML = sanitizeHTML(`
                <option value="">선택하세요</option>
                <option value="논">🌾 논</option>
                <option value="밭">🥬 밭</option>
                <option value="과수">🍎 과수</option>
                <option value="시설">🏠 시설</option>
                <option value="임야">🌲 임야</option>
                <option value="성토">🚜 성토</option>
            `);
            subCategorySelect.value = firstLog.subCategory || '';
        }

        if (this.purposeSelect) this.purposeSelect.value = firstLog.purpose || '';
        if (this.landClass1Select) this.landClass1Select.value = firstLog.landClass1 || LAND_CLASS1_DEFAULT;

        const receptionMethodBtns = document.querySelectorAll('.reception-method-btn');
        receptionMethodBtns.forEach(btn => {
            btn.classList.remove('active');
            if (btn.dataset.method === firstLog.receptionMethod) btn.classList.add('active');
        });
        if (this.receptionMethodInput) this.receptionMethodInput.value = firstLog.receptionMethod || '';

        const noteInput = document.getElementById('note');
        if (noteInput) noteInput.value = firstLog.note || '';

        // 필지 카드 렌더링 - 같은 parcelIndex의 서브넘버 레코드는 하나의 필지로 합침
        this.parcels = [];
        this.parcelIdCounter = 0;
        if (this.parcelsContainer) this.parcelsContainer.innerHTML = '';

        // parcelIndex 기준으로 그룹화 (서브넘버 = 같은 필지의 다른 작물)
        const parcelMap = new Map();
        groupLogs.forEach(log => {
            const pIdx = log.parcelIndex || 1;
            if (!parcelMap.has(pIdx)) {
                parcelMap.set(pIdx, []);
            }
            parcelMap.get(pIdx).push(log);
        });

        // parcelIndex 순서대로 필지 카드 생성
        const sortedParcelIndices = [...parcelMap.keys()].sort((a, b) => a - b);
        const parcelBundleIds = [];
        sortedParcelIndices.forEach(pIdx => {
            const logsForParcel = parcelMap.get(pIdx);
            const firstLog = logsForParcel[0];
            parcelBundleIds.push(logsForParcel.map(l => window.SampleBundle.bundleIdOf(l)).find(Boolean) || '');
            // parcels[0]가 없어도 카드를 건너뛰지 않고 최상위 필드로 합성 (필지 누락 방지)
            const parcel = firstLog.parcels?.[0] || {};

            // 같은 필지의 여러 작물을 합침 — 각 로그의 crops가 비면 cropsDisplay/area로 폴백
            // 작물마다 원래 레코드 id를 단다 — 작물 창의 지우기·고치기·더하기를 거쳐도 따라다닌다 (SAMPL-1-201)
            const tagKey = window.SoilLogRecord.ORIG_LOG_KEY;
            const mergedCrops = [];
            logsForParcel.forEach(log => {
                const logCrops = log.parcels?.[0]?.crops;
                const source = (logCrops && logCrops.length > 0)
                    ? logCrops.map(c => ({ ...c }))
                    : window.SoilLogRecord.cropsFromDisplay(log);
                window.SoilResultRekey.tagCrops(source, log, 0); // 결과의 원래 행 키 (SAMPL-1-202)
                source.forEach(c => mergedCrops.push({ ...c, [tagKey]: String(log.id) }));
            });

            const parcelId = `parcel-${this.parcelIdCounter++}`;
            const newParcel = {
                id: parcelId,
                lotAddress: parcel.lotAddress || firstLog.lotAddress || '',
                isMountain: parcel.isMountain || false,
                // 깊은 복사 — 저장 레코드와의 별칭 차단 (위 `populateFormForEdit` 주석 참조)
                subLots: window.SubLotIdentity.cloneSubLots(parcel.subLots),
                crops: mergedCrops.length > 0 ? mergedCrops : [{ name: '', area: '' }],
                category: window.SoilLogRecord.resolveParcelCategory(parcel.category, firstLog),
                purpose: window.SoilLogRecord.resolveParcelPurpose(parcel.purpose, firstLog),
                note: parcel.note || '',
                // 이 카드가 연 레코드 — 저장 때 이 레코드만 잇는다 (SAMPL-1-201). 기록에는 들어가지 않는다
                origLogIds: logsForParcel.map(l => String(l.id))
            };
            window.SoilResultRekey.tagSubLots(newParcel.subLots, firstLog, 0);
            this.parcels.push(newParcel);
            this.renderParcelCard(newParcel, this.parcels.length);
        });

        // 저장된 묶음을 되살린다 (SAMPL-1-200) — 묶음마다 1, 2 … 번호, 저장 때 예전 id를 잇는다
        const restored = window.SampleBundle.restoreBundleNos(parcelBundleIds);
        this.bundleMode = restored.nos.some(n => n > 0) ? 'bundle' : 'separate';
        this.editingBundleIdsByNo = restored.idsByNo;
        this.parcels.forEach((p, i) => { p.bundleNo = restored.nos[i] || 0; });

        // 필지가 하나도 없으면 빈 카드 추가
        if (this.parcels.length === 0) this.addParcel();

        this.updateParcelsData();
        this.refreshBundleUI();

        this.rememberEditOrigin(); // 그룹 수정은 enterEditModeUI 를 거치지 않는다
        // 버튼 상태 변경
        if (this.navSubmitBtn) {
            this.navSubmitBtn.title = '수정 완료';
            this.navSubmitBtn.classList.add('btn-edit-mode');
        }

        // 폼 뷰로 전환
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        document.getElementById('formView').classList.add('active');
        document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
        document.querySelector('.nav-btn[data-view="form"]').classList.add('active');

        setTimeout(() => {
            this.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
    }

    // ========================================
    // 검색/필터 (공통 4조건은 Base filterAndRenderLogs — soil 고유 조건만 오버라이드)
    // ========================================

    // Override: 타입 고유 필터 — 필지(lot) 다단계 매칭 + 목적(purpose)
    matchesTypeSpecificFilters(log) {
        return this.matchesLotFilter(log) && this.matchesPurposeFilter(log) && this.matchesLandClass1Filter(log);
    }

    matchesLandClass1Filter(log) {
        return !this.currentSearchFilter.landClass1 ||
            (log.landClass1 || LAND_CLASS1_DEFAULT) === this.currentSearchFilter.landClass1;
    }

    matchesLotFilter(log) {
        if (!this.currentSearchFilter.lot) return true;

        const searchQuery = this.currentSearchFilter.lot.trim().toLowerCase();
        const searchTerms = searchQuery.split(/\s+/).filter(t => t);

        const getSubLotAddress = (subLot) => {
            if (typeof subLot === 'string') return subLot.toLowerCase();
            if (subLot && typeof subLot === 'object' && subLot.lotAddress) return subLot.lotAddress.toLowerCase();
            return '';
        };

        if (!log.parcels || log.parcels.length === 0) return false;

        return log.parcels.some(parcel => {
            const lotAddrLower = parcel.lotAddress ? parcel.lotAddress.toLowerCase() : '';
            if (lotAddrLower.includes(searchQuery)) return true;
            if (searchTerms.every(term => lotAddrLower.includes(term))) return true;
            if (searchTerms.length === 1) {
                const term = searchTerms[0];
                if (parcel.subLots && parcel.subLots.length > 0) {
                    if (parcel.subLots.some(subLot => {
                        const addr = getSubLotAddress(subLot);
                        return addr && addr.includes(term);
                    })) return true;
                }
            }
            if (searchTerms.length >= 2) {
                const riTerm = searchTerms[0];
                const lotTerms = searchTerms.slice(1);
                const matchesRi = lotAddrLower.includes(riTerm);
                if (matchesRi && parcel.subLots && parcel.subLots.length > 0) {
                    const matchesSubLots = lotTerms.every(lotTerm =>
                        parcel.subLots.some(subLot => {
                            const addr = getSubLotAddress(subLot);
                            return addr && addr.includes(lotTerm);
                        })
                    );
                    if (matchesSubLots) return true;
                }
            }
            return false;
        });
    }

    matchesPurposeFilter(log) {
        return !this.currentSearchFilter.purpose ||
            (log.purpose || '') === this.currentSearchFilter.purpose;
    }

    /**
     * 현재 경지구분 1차 탭으로 필터링된 레코드 반환. (SAMPL-1-95, soil 이식)
     * 탭이 '전체'(빈 값)면 전체 sampleLogs 반환.
     * 통계·엑셀 내보내기가 현재 탭 데이터 기준으로 동작하도록 사용.
     * @returns {Array}
     */
    getTabFilteredLogs() {
        const tab = this.currentSearchFilter.landClass1;
        if (!tab) return this.sampleLogs;
        return this.sampleLogs.filter(log => (log.landClass1 || LAND_CLASS1_DEFAULT) === tab);
    }

    // Override: 검색 버튼 상태 판정 키 — lot/purpose 추가
    // landClass1(경지구분 탭)은 제외: 탭 has-filter는 updateSearchButtonState에서 독립 표시하므로,
    // 여기 포함하면 탭만 켜도 🔍검색 버튼이 불필요하게 '검색 중'으로 강조됨 (SAMPL-1-84 리뷰).
    getFilterKeys() {
        return [...super.getFilterKeys(), 'lot', 'purpose'];
    }

    // Override: 공통 검색 버튼 갱신 + soil 고유 purposeFilter 표시
    updateSearchButtonState() {
        super.updateSearchButtonState();
        const purposeFilter = document.getElementById('purposeFilter');
        if (purposeFilter) {
            if (this.currentSearchFilter.purpose) {
                purposeFilter.classList.add('has-filter');
            } else {
                purposeFilter.classList.remove('has-filter');
            }
        }
        const landClass1Tab = this.landClass1Tab || document.getElementById('landClass1Tab');
        if (landClass1Tab) {
            if (this.currentSearchFilter.landClass1) {
                landClass1Tab.classList.add('has-filter');
            } else {
                landClass1Tab.classList.remove('has-filter');
            }
        }
    }

    // ========================================
    // 통계 기능
    // ========================================

    calculateStatistics() {
        // SAMPL-1-95: 현재 경지구분 탭 기준으로 집계 (경지구분별·수령방법별은 전체 유지)
        const logs = this.getTabFilteredLogs();
        const total = logs.length;
        const completed = logs.filter(log => log.isComplete).length;
        const pending = total - completed;

        const bySubCategory = {};
        const categoryMapping = {
            '논': { label: '🌾 논', class: 'category-rice' },
            '밭': { label: '🥬 밭', class: 'category-field' },
            '과수': { label: '🍎 과수', class: 'category-fruit' },
            '시설': { label: '🏠 시설', class: 'category-facility' },
            '임야': { label: '🌲 임야', class: 'category-forest' },
            '성토': { label: '🏗️ 성토', class: 'category-fill' },
            '기타': { label: '📦 기타', class: 'category-other' }
        };

        logs.forEach(log => {
            const category = log.subCategory || '기타';
            if (!bySubCategory[category]) {
                bySubCategory[category] = { count: 0, ...categoryMapping[category] || categoryMapping['기타'] };
            }
            bySubCategory[category].count++;
        });

        const purposeMapping = {
            '일반재배': { label: '🌾 일반재배', class: 'purpose-general' },
            '유기': { label: '♻️ 유기', class: 'purpose-organic' },
            '무농약': { label: '🍃 무농약', class: 'purpose-nopesticide' },
            'GAP': { label: '✅ GAP', class: 'purpose-gap' },
            '저탄소': { label: '🌱 저탄소', class: 'purpose-lowcarbon' }
        };
        const byPurpose = {};
        Object.entries(purposeMapping).forEach(([key, val]) => {
            byPurpose[key] = { count: 0, ...val };
        });

        logs.forEach(log => {
            const purpose = log.purpose || '기타';
            if (!byPurpose[purpose]) {
                byPurpose[purpose] = { count: 0, ...purposeMapping[purpose] || { label: purpose, class: 'purpose-general' } };
            }
            byPurpose[purpose].count++;
        });

        const byMonth = {};
        const monthNames = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];
        for (let i = 1; i <= 12; i++) {
            const monthKey = String(i).padStart(2, '0');
            byMonth[monthKey] = { count: 0, completed: 0, pending: 0, label: monthNames[i - 1], class: 'month' };
        }
        logs.forEach(log => {
            if (log.date) {
                const monthNum = log.date.substring(5, 7);
                if (byMonth[monthNum]) {
                    byMonth[monthNum].count++;
                    if (log.isComplete) { byMonth[monthNum].completed++; } else { byMonth[monthNum].pending++; }
                }
            }
        });

        const byQuarter = {
            Q1: { count: 0, completed: 0, pending: 0, label: '1분기 (1~3월)' },
            Q2: { count: 0, completed: 0, pending: 0, label: '2분기 (4~6월)' },
            Q3: { count: 0, completed: 0, pending: 0, label: '3분기 (7~9월)' },
            Q4: { count: 0, completed: 0, pending: 0, label: '4분기 (10~12월)' }
        };
        Object.entries(byMonth).forEach(([monthKey, data]) => {
            const monthNum = parseInt(monthKey, 10);
            let quarter;
            if (monthNum <= 3) quarter = 'Q1';
            else if (monthNum <= 6) quarter = 'Q2';
            else if (monthNum <= 9) quarter = 'Q3';
            else quarter = 'Q4';
            byQuarter[quarter].count += data.count;
            byQuarter[quarter].completed += data.completed;
            byQuarter[quarter].pending += data.pending;
        });

        const byReceptionMethod = {};
        const methodMapping = {
            '우편': { label: '📮 우편', class: 'method-mail' },
            '이메일': { label: '📧 이메일', class: 'method-email' },
            '팩스': { label: '📠 팩스', class: 'method-fax' },
            '직접방문': { label: '🚶 직접방문', class: 'method-visit' }
        };
        // 수령방법별 집계: 경지구분 간 비교 목적이므로 전체 기준 유지
        this.sampleLogs.forEach(log => {
            const method = log.receptionMethod || '기타';
            if (!byReceptionMethod[method]) {
                byReceptionMethod[method] = { count: 0, ...methodMapping[method] || { label: method, class: 'method-mail' } };
            }
            byReceptionMethod[method].count++;
        });

        // 경지구분별 집계: 경지구분 간 비교가 목적이므로 탭 필터와 무관하게 전체 기준
        const byLandClass = {};
        this.sampleLogs.forEach(log => {
            const landClass = log.landClass1 || LAND_CLASS1_DEFAULT;
            if (!byLandClass[landClass]) {
                byLandClass[landClass] = { count: 0, ...LAND_CLASS1_STATS_MAPPING[landClass] || { label: landClass, class: 'category-other' } };
            }
            byLandClass[landClass].count++;
        });

        return { total, completed, pending, bySubCategory, byPurpose, byMonth, byQuarter, byReceptionMethod, byLandClass };
    }

    openStatisticsModal() {
        if (!this.statisticsModal) return;
        const stats = this.calculateStatistics();
        document.getElementById('statTotalCount').textContent = stats.total.toLocaleString();
        document.getElementById('statCompletedCount').textContent = stats.completed.toLocaleString();
        document.getElementById('statPendingCount').textContent = stats.pending.toLocaleString();
        const completedRate = stats.total > 0 ? ((stats.completed / stats.total) * 100).toFixed(1) : 0;
        const pendingRate = stats.total > 0 ? ((stats.pending / stats.total) * 100).toFixed(1) : 0;
        const totalBadge = document.getElementById('statTotalBadge');
        const completedRateEl = document.getElementById('statCompletedRate');
        const pendingRateEl = document.getElementById('statPendingRate');
        if (totalBadge) totalBadge.textContent = `${stats.total}건`;
        if (completedRateEl) completedRateEl.textContent = `${completedRate}%`;
        if (pendingRateEl) pendingRateEl.textContent = `${pendingRate}%`;
        this.renderVerticalBarChart('statsByCategory', stats.bySubCategory);
        this.renderHorizontalBarChart('statsByPurpose', stats.byPurpose);
        this.renderHorizontalBarChart('statsByLandClass', stats.byLandClass);
        this.renderMonthlyChart('statsByMonth', stats.byMonth);
        this.renderQuarterlySummary('statsQuarterly', stats.byQuarter);
        this.renderMethodCards('statsByReceptionMethod', stats.byReceptionMethod);
        const monthRange = document.getElementById('statsMonthRange');
        if (monthRange) monthRange.textContent = `${this.selectedYear}년 1월 ~ 12월`;
        this.statisticsModal.classList.remove('hidden');
    }

    renderVerticalBarChart(containerId, data) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const entries = Object.entries(data).sort((a, b) => b[1].count - a[1].count);
        if (entries.length === 0) {
            container.innerHTML = sanitizeHTML('<div class="stats-empty">데이터가 없습니다</div>');
            return;
        }
        const maxCount = Math.max(...entries.map(([, v]) => v.count));
        container.innerHTML = '';
        const barsDiv = document.createElement('div');
        barsDiv.className = 'vertical-bars';
        entries.forEach(([key, value]) => {
            const heightPercent = maxCount > 0 ? (value.count / maxCount) * 100 : 0;
            const group = document.createElement('div');
            group.className = 'vertical-bar-group';
            const barContainer = document.createElement('div');
            barContainer.className = 'vertical-bar-container';
            const bar = document.createElement('div');
            bar.className = `vertical-bar ${value.class}`;
            bar.style.height = `${heightPercent}%`;
            barContainer.appendChild(bar);
            const label = document.createElement('span');
            label.className = 'vertical-bar-label';
            label.textContent = value.label;
            group.appendChild(barContainer);
            group.appendChild(label);
            barsDiv.appendChild(group);
        });
        container.appendChild(barsDiv);
    }

    renderHorizontalBarChart(containerId, data) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const entries = Object.entries(data).sort((a, b) => b[1].count - a[1].count);
        if (entries.length === 0) {
            container.innerHTML = sanitizeHTML('<div class="stats-empty">데이터가 없습니다</div>');
            return;
        }
        const maxCount = Math.max(...entries.map(([, v]) => v.count));
        container.innerHTML = '';
        entries.forEach(([key, value]) => {
            const percent = maxCount > 0 ? (value.count / maxCount) * 100 : 0;
            const item = document.createElement('div');
            item.className = 'stat-bar-item';
            const label = document.createElement('span');
            label.className = 'stat-bar-label';
            label.textContent = value.label;
            const wrapper = document.createElement('div');
            wrapper.className = 'stat-bar-wrapper';
            const bar = document.createElement('div');
            bar.className = `stat-bar ${value.class}`;
            bar.style.width = `${percent}%`;
            wrapper.appendChild(bar);
            const val = document.createElement('span');
            val.className = 'stat-bar-value-outside';
            val.textContent = value.count;
            item.appendChild(label);
            item.appendChild(wrapper);
            item.appendChild(val);
            container.appendChild(item);
        });
    }

    renderMethodCards(containerId, data) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const entries = Object.entries(data).sort((a, b) => b[1].count - a[1].count);
        if (entries.length === 0) {
            container.innerHTML = sanitizeHTML('<div class="stats-empty">데이터가 없습니다</div>');
            return;
        }
        container.innerHTML = '';
        entries.forEach(([key, value]) => {
            const card = document.createElement('div');
            card.className = 'method-card';
            const name = document.createElement('span');
            name.className = 'method-card-name';
            name.textContent = value.label;
            const count = document.createElement('span');
            count.className = 'method-card-count';
            count.textContent = value.count;
            card.appendChild(name);
            card.appendChild(count);
            container.appendChild(card);
        });
    }

    renderBarChart(containerId, data, prefix) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const entries = Object.entries(data).sort((a, b) => b[1].count - a[1].count);
        if (entries.length === 0) {
            container.innerHTML = sanitizeHTML('<div class="stats-empty">데이터가 없습니다</div>');
            return;
        }
        const maxCount = Math.max(...entries.map(([, v]) => v.count));
        container.innerHTML = sanitizeHTML(entries.map(([key, value]) => {
            const percent = maxCount > 0 ? (value.count / maxCount) * 100 : 0;
            const showInside = percent > 20;
            return `
                <div class="stat-bar-item">
                    <span class="stat-bar-label">${value.label}</span>
                    <div class="stat-bar-wrapper">
                        <div class="stat-bar ${value.class}" style="width: ${percent}%"></div>
                        ${showInside ? `<span class="stat-bar-count">${value.count}건</span>` : ''}
                    </div>
                    ${!showInside ? `<span style="font-size: 0.75rem; color: #6b7280; min-width: 40px;">${value.count}건</span>` : ''}
                </div>
            `;
        }).join(''));
    }

    renderMonthlyChart(containerId, data) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const entries = Object.entries(data).sort((a, b) => a[0].localeCompare(b[0]));
        const maxCount = Math.max(...entries.map(([, v]) => v.count), 1);
        const totalCount = entries.reduce((sum, [, v]) => sum + v.count, 0);
        if (totalCount === 0) {
            container.innerHTML = sanitizeHTML('<div class="stats-empty">데이터가 없습니다</div>');
            return;
        }
        container.innerHTML = '';
        const chart = document.createElement('div');
        chart.className = 'monthly-chart';
        const barsRow = document.createElement('div');
        barsRow.className = 'monthly-bars';
        entries.forEach(([key, value]) => {
            const heightPercent = maxCount > 0 ? (value.count / maxCount) * 100 : 0;
            const completedPercent = value.count > 0 ? (value.completed / value.count) * 100 : 0;
            const group = document.createElement('div');
            group.className = 'monthly-bar-group';
            const barContainer = document.createElement('div');
            barContainer.className = 'monthly-bar-container';
            const stack = document.createElement('div');
            stack.className = 'monthly-bar-stack';
            stack.style.height = `${heightPercent}%`;
            const completed = document.createElement('div');
            completed.className = 'monthly-bar-completed';
            completed.style.height = `${completedPercent}%`;
            completed.title = `완료: ${value.completed}건`;
            const pending = document.createElement('div');
            pending.className = 'monthly-bar-pending';
            pending.style.height = `${100 - completedPercent}%`;
            pending.title = `미완료: ${value.pending}건`;
            stack.appendChild(completed);
            stack.appendChild(pending);
            barContainer.appendChild(stack);
            if (value.count > 0) {
                const val = document.createElement('span');
                val.className = 'monthly-bar-value';
                val.textContent = value.count;
                barContainer.appendChild(val);
            }
            const label = document.createElement('span');
            label.className = 'monthly-bar-label';
            label.textContent = value.label;
            group.appendChild(barContainer);
            group.appendChild(label);
            barsRow.appendChild(group);
        });
        chart.appendChild(barsRow);
        const legend = document.createElement('div');
        legend.className = 'monthly-legend';
        legend.innerHTML = sanitizeHTML('<span class="legend-item"><span class="legend-color completed"></span> 완료</span><span class="legend-item"><span class="legend-color pending"></span> 미완료</span>');
        chart.appendChild(legend);
        container.appendChild(chart);
    }

    renderQuarterlySummary(containerId, data) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const totalCount = Object.values(data).reduce((sum, q) => sum + q.count, 0);
        container.innerHTML = sanitizeHTML(`
            <div class="quarterly-summary">
                ${Object.entries(data).map(([key, value]) => {
                    const percent = totalCount > 0 ? ((value.count / totalCount) * 100).toFixed(1) : 0;
                    const completionRate = value.count > 0 ? ((value.completed / value.count) * 100).toFixed(0) : 0;
                    return `
                        <div class="quarterly-item">
                            <div class="quarterly-label">${value.label}</div>
                            <div class="quarterly-stats">
                                <span class="quarterly-count">${value.count}건</span>
                                <span class="quarterly-percent">(${percent}%)</span>
                            </div>
                            <div class="quarterly-completion">
                                <div class="completion-bar">
                                    <div class="completion-fill" style="width: ${completionRate}%"></div>
                                </div>
                                <span class="completion-text">완료율 ${completionRate}%</span>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `);
    }

    // ========================================
    // 체크박스 선택 기능
    // ========================================

    updateSelectAllState() {
        const rowCheckboxes = this.tableBody.querySelectorAll('.row-checkbox');
        const checkedBoxes = this.tableBody.querySelectorAll('.row-checkbox:checked');

        if (this.selectAllCheckbox) {
            if (rowCheckboxes.length === 0) {
                this.selectAllCheckbox.checked = false;
                this.selectAllCheckbox.indeterminate = false;
            } else if (checkedBoxes.length === 0) {
                this.selectAllCheckbox.checked = false;
                this.selectAllCheckbox.indeterminate = false;
            } else if (checkedBoxes.length === rowCheckboxes.length) {
                this.selectAllCheckbox.checked = true;
                this.selectAllCheckbox.indeterminate = false;
            } else {
                this.selectAllCheckbox.checked = false;
                this.selectAllCheckbox.indeterminate = true;
            }
        }
    }

    updateSelectedCount() {
        const checkedBoxes = this.tableBody.querySelectorAll('.row-checkbox:checked');
        const count = checkedBoxes.length;

        let badge = document.getElementById('selectedCountBadge');
        if (count > 0) {
            if (!badge) {
                badge = document.createElement('span');
                badge.id = 'selectedCountBadge';
                badge.className = 'selected-count-badge';
                const recordCount = document.getElementById('recordCount');
                if (recordCount) {
                    recordCount.parentNode.insertBefore(badge, recordCount.nextSibling);
                }
            }
            badge.textContent = `${count}건 선택`;
        } else if (badge) {
            badge.remove();
        }

        this.log(`${count}개 항목 선택됨`);
    }

    getSelectedIds() {
        const checkedBoxes = this.tableBody.querySelectorAll('.row-checkbox:checked');
        return Array.from(checkedBoxes).map(cb => cb.dataset.id);
    }

    selectByName(farmerKey) {
        const rowCheckboxes = this.tableBody.querySelectorAll('.row-checkbox');
        const targetCheckboxes = [];

        rowCheckboxes.forEach(cb => {
            const tr = cb.closest('tr');
            const nameCell = tr?.querySelector('.col-name');
            if (nameCell && nameCell.dataset.farmerKey === farmerKey) {
                targetCheckboxes.push(cb);
            }
        });

        if (targetCheckboxes.length === 0) return;

        const allChecked = targetCheckboxes.every(cb => cb.checked);
        targetCheckboxes.forEach(cb => { cb.checked = !allChecked; });

        this.updateSelectAllState();
        this.updateSelectedCount();
    }

    // ========================================
    // 라벨 인쇄 기능
    // ========================================

    // openLabelPrintWithData → Base 승격. soil은 address 재파싱 변형이므로 훅만 오버라이드 (L1 Phase 3 P3-B)
    getLabelAddressParts(log) {
        const addressFull = log.address || '';
        const zipMatch = addressFull.match(/^\((\d{5})\)\s*/);
        const postalCode = zipMatch ? zipMatch[1] : '';
        const address = zipMatch ? addressFull.replace(zipMatch[0], '') : addressFull;
        return { address: address, postalCode: postalCode };
    }

    // ========================================
    // 등록 결과 모달
    // ========================================

    showRegistrationResult(logData) {
        this.currentRegistrationData = logData;
        const areaText = this.formatAreaWithUnit || window.SampleUtils?.formatAreaWithUnit || ((v) => v);

        const basicRows = [
            { label: '접수번호', value: logData.receptionNumber },
            { label: '접수일자', value: logData.date },
            { label: '성명', value: logData.name },
            { label: '전화번호', value: logData.phoneNumber },
            { label: '주소', value: [logData.addressRoad || logData.address, logData.addressDetail].filter(Boolean).join(' ') || '-' },
            { label: '구분', value: logData.subCategory || '-' },
            { label: '목적 (용도)', value: logData.purpose || '-' },
            { label: '수령 방법', value: logData.receptionMethod || '-' },
            { label: '비고', value: logData.note || '-' }
        ];

        BaseSampleManager.buildResultTable(this.resultTableBody, basicRows);

        if (logData.parcels && logData.parcels.length > 0) {
            const tr = document.createElement('tr');
            const th = document.createElement('th');
            th.textContent = '필지 정보';
            th.style.verticalAlign = 'top';
            const td = document.createElement('td');
            const parcelsDiv = document.createElement('div');
            parcelsDiv.className = 'parcels-section';

            logData.parcels.forEach((parcel, idx) => {
                const parcelDiv = document.createElement('div');
                parcelDiv.className = 'parcel-item';
                const header = document.createElement('div');
                header.className = 'parcel-header';
                header.textContent = parcel.receptionNumber
                    ? `필지 ${idx + 1} · 접수번호 ${parcel.receptionNumber}` : `필지 ${idx + 1}`;
                const bundleLabel = (logData.bundleLabels || [])[idx];
                if (bundleLabel) {
                    const badge = document.createElement('span');
                    badge.className = 'bundle-badge';
                    badge.textContent = `묶음 ${parcel.bundleNo || ''} · ${bundleLabel}`;
                    header.appendChild(badge);
                }
                parcelDiv.appendChild(header);
                const addressDiv = document.createElement('div');
                addressDiv.textContent = parcel.lotAddress;
                parcelDiv.appendChild(addressDiv);

                const noteDiv = document.createElement('div');
                noteDiv.className = 'text-sm text-gray';
                noteDiv.textContent = '기타주소: ' + (parcel.note || '-');
                parcelDiv.appendChild(noteDiv);

                const view = window.SoilLogRecord.registrationParcelView(parcel, parcel.receptionNumber || logData.receptionNumber);
                const cropTags = (crops) => {
                    const cropList = document.createElement('div');
                    cropList.className = 'crop-list';
                    crops.forEach(crop => {
                        const cropTag = document.createElement('span');
                        cropTag.className = 'crop-tag';
                        cropTag.textContent = `${crop.name}: ${areaText(crop.area, crop.unit)}`;
                        cropList.appendChild(cropTag);
                    });
                    return cropList;
                };

                if (view.crops.length > 0) {
                    parcelDiv.appendChild(cropTags(view.crops));
                } else {
                    const noCrop = document.createElement('span');
                    noCrop.className = 'text-gray';
                    noCrop.textContent = '작물 정보 없음';
                    parcelDiv.appendChild(noCrop);
                }

                view.subLots.forEach(sub => {
                    const subDiv = document.createElement('div');
                    subDiv.className = 'sublot-result';
                    const subHead = document.createElement('div');
                    subHead.className = 'text-sm';
                    subHead.textContent = `하위필지 ${sub.number} · ${sub.lotAddress || '-'}`;
                    subDiv.appendChild(subHead);
                    if (sub.crops.length > 0) {
                        subDiv.appendChild(cropTags(sub.crops));
                    } else {
                        const none = document.createElement('span');
                        none.className = 'text-gray';
                        none.textContent = '작물 정보 없음';
                        subDiv.appendChild(none);
                    }
                    parcelDiv.appendChild(subDiv);
                });

                parcelsDiv.appendChild(parcelDiv);
            });

            td.appendChild(parcelsDiv);
            tr.appendChild(th);
            tr.appendChild(td);
            this.resultTableBody.appendChild(tr);
        }

        // 주소 검증 상태 UI 초기화
        const verifyStatus = document.getElementById('addressVerifyStatus');
        const verifySpinner = document.getElementById('verifySpinner');
        const verifyResult = document.getElementById('verifyResult');
        const closeBtn = document.getElementById('closeResultBtn');
        const exportBtn = document.getElementById('exportResultBtn');
        const editBtn = document.getElementById('editResultBtn');

        if (verifyStatus) verifyStatus.style.display = 'block';
        if (verifySpinner) verifySpinner.style.display = 'flex';
        if (verifyResult) { verifyResult.style.display = 'none'; verifyResult.innerHTML = ''; }
        if (closeBtn) closeBtn.disabled = true;
        if (exportBtn) exportBtn.disabled = true;
        if (editBtn) editBtn.style.display = 'none';

        if (this.registrationResultModal) this.registrationResultModal.classList.remove('hidden');
    }

    /**
     * 등록 완료 모달에서 주소 검증 실행 후 결과 반영
     */
    async runVerificationForModal(newLogs) {
        this._verificationInProgress = true;
        const verifySpinner = document.getElementById('verifySpinner');
        const verifyResult = document.getElementById('verifyResult');
        const closeBtn = document.getElementById('closeResultBtn');
        const exportBtn = document.getElementById('exportResultBtn');
        const editBtn = document.getElementById('editResultBtn');

        try {
            await this.validateAndMarkLogs(newLogs);
        } catch (err) {
            (window.logger?.error || console.error)('VWORLD 검증 오류:', err);
        }

        this._verificationInProgress = false;

        // 검증 결과 확인
        const invalidLogs = newLogs.filter(l => l.addressVerified === false);
        const validLogs = newLogs.filter(l => l.addressVerified === true);
        const skipLogs = newLogs.filter(l => l.addressVerified === undefined);

        // 스피너 숨기고 결과 표시
        if (verifySpinner) verifySpinner.style.display = 'none';
        if (verifyResult) {
            verifyResult.style.display = 'block';
            if (invalidLogs.length > 0) {
                // 불일치 주소 목록 (필지만)
                const invalidAddresses = [];
                invalidLogs.forEach(log => {
                    if (log.parcels) {
                        log.parcels.forEach(p => {
                            if (p.lotAddress) invalidAddresses.push(p.lotAddress);
                        });
                    }
                });
                verifyResult.className = 'verify-result verify-fail';
                verifyResult.innerHTML = `<span>&#10060; 필지 주소 ${invalidLogs.length}건 불일치</span>` +
                    (invalidAddresses.length > 0 ? `<div class="verify-addresses">${escapeHTML(invalidAddresses.join(', '))}</div>` : '');
            } else if (skipLogs.length === newLogs.length) {
                verifyResult.className = 'verify-result verify-skip';
                verifyResult.innerHTML = '<span>&#9888; 주소 검증을 수행할 수 없습니다 (API 키 또는 네트워크 확인)</span>';
            } else {
                verifyResult.className = 'verify-result verify-pass';
                verifyResult.innerHTML = `<span>&#9989; 필지 주소 ${validLogs.length}건 검증 완료</span>`;
            }
        }

        // 버튼 활성화
        if (closeBtn) closeBtn.disabled = false;
        if (exportBtn) exportBtn.disabled = false;

        // 불일치 시 수정 버튼 표시
        if (invalidLogs.length > 0 && editBtn) {
            editBtn.style.display = 'inline-block';
            editBtn.textContent = '수정';
        }
    }

    closeRegistrationResultModal() {
        if (this._verificationInProgress) return; // 검증 중 닫기 방지
        if (this.registrationResultModal) this.registrationResultModal.classList.add('hidden');
        this.currentRegistrationData = null;
    }

    // ========================================
    // 지역 선택 모달 (중복 리 이름)
    // ========================================

    showRegionSelectionModal(parseResult, parcelId, inputElement) {
        this.regionSelectionModalData = { result: parseResult, parcelId, inputElement };
        const duplicateVillageName = document.getElementById('duplicateVillageName');
        const regionOptions = document.getElementById('regionOptions');

        if (duplicateVillageName) duplicateVillageName.textContent = parseResult.villageName;

        if (regionOptions) {
            regionOptions.innerHTML = sanitizeHTML(parseResult.locations.map((location, index) => `
                <div class="region-option" data-index="${index}">
                    <div class="region-option-content">
                        <div class="region-option-title">${escapeHTML(location.fullAddress)}</div>
                        <div class="region-option-subtitle">${escapeHTML(location.region)} ${escapeHTML(location.district)}</div>
                    </div>
                    <div class="region-option-icon">→</div>
                </div>
            `).join(''));

            regionOptions.querySelectorAll('.region-option').forEach(option => {
                option.addEventListener('click', () => {
                    const index = parseInt(option.dataset.index, 10);
                    this.selectRegion(index);
                });
            });
        }

        if (this.regionSelectionModal) this.regionSelectionModal.classList.remove('hidden');
    }

    selectRegion(index) {
        if (!this.regionSelectionModalData) return;
        const location = this.regionSelectionModalData.result.locations[index];
        const lotNumber = this.regionSelectionModalData.result.lotNumber;
        const fullAddress = lotNumber ? `${location.fullAddress} ${lotNumber}` : location.fullAddress;
        this.regionSelectionModalData.inputElement.value = fullAddress;
        this.updateParcelLotAddress(this.regionSelectionModalData.parcelId);
        this.closeRegionSelectionModal();
        this.showToast('지역이 선택되었습니다', 'success');
    }

    closeRegionSelectionModal() {
        if (this.regionSelectionModal) this.regionSelectionModal.classList.add('hidden');
        this.regionSelectionModalData = null;
    }

    // ========================================
    // 데이터 평탄화
    // ========================================

    flattenLogsForTable(logs) {
        const rows = [];
        logs.forEach(log => {
            if (log.parcels && log.parcels.length > 0) {
                let subLotIndex = 1;
                const singleParcelLog = log.parcels.length === 1;
                log.parcels.forEach(parcel => {
                    // SAMPL-1-119: parcels[0]가 비어있는 레코드(레거시/동기화/부분저장)는
                    // 단일 필지에 한해 최상위 cropsDisplay/area로 폴백 (편집 폼과 동일 동작)
                    const effectiveCrops = (parcel.crops && parcel.crops.length > 0)
                        ? parcel.crops
                        : (singleParcelLog ? window.SoilLogRecord.cropsFromDisplay(log) : []);
                    const cropsDisplay = effectiveCrops.length > 0
                        ? effectiveCrops.map(c => c.name).join(', ') : '-';
                    let m2Total = 0;
                    let pyeongTotal = 0;
                    effectiveCrops.forEach(c => {
                        const area = parseFloat(c.area) || 0;
                        if (c.unit === 'pyeong') { pyeongTotal += area; } else { m2Total += area; }
                    });
                    const areaParts = [];
                    if (m2Total > 0) areaParts.push(`${m2Total.toLocaleString()}㎡`);
                    if (pyeongTotal > 0) areaParts.push(`${pyeongTotal.toLocaleString()}평`);
                    const areaDisplay = areaParts.length > 0 ? areaParts.join(' / ') : '-';
                    const effectiveLotAddress = parcel.lotAddress || (singleParcelLog ? log.lotAddress : '');
                    const lotAddressDisplay = effectiveLotAddress
                        ? (parcel.isMountain ? `${effectiveLotAddress} (산)` : effectiveLotAddress) : '-';

                    rows.push({
                        ...log,
                        _ref: this.rowRef(log),
                        _isFirstRow: subLotIndex === 1,
                        _subLotIndex: subLotIndex,
                        _displayNumber: log.receptionNumber,
                        _lotAddress: lotAddressDisplay,
                        _cropsDisplay: cropsDisplay,
                        _areaDisplay: areaDisplay,
                        _parcelPurpose: window.SoilLogRecord.resolveParcelPurpose(parcel.purpose, log)
                    });
                    subLotIndex++;

                    if (parcel.subLots && parcel.subLots.length > 0) {
                        parcel.subLots.forEach((subLot, idx) => {
                            const lotAddress = typeof subLot === 'string' ? subLot : subLot.lotAddress;
                            const subLotCrops = typeof subLot === 'string' ? [] : (subLot.crops || []);
                            const subLotCropsDisplay = subLotCrops.length > 0
                                ? subLotCrops.map(c => c.name).join(', ') : '-';
                            let subM2Total = 0;
                            let subPyeongTotal = 0;
                            subLotCrops.forEach(c => {
                                const area = parseFloat(c.area) || 0;
                                if (c.unit === 'pyeong') { subPyeongTotal += area; } else { subM2Total += area; }
                            });
                            const subAreaParts = [];
                            if (subM2Total > 0) subAreaParts.push(`${subM2Total.toLocaleString()}㎡`);
                            if (subPyeongTotal > 0) subAreaParts.push(`${subPyeongTotal.toLocaleString()}평`);
                            const subAreaDisplay = subAreaParts.length > 0 ? subAreaParts.join(' / ') : '-';

                            rows.push({
                                ...log,
                                _ref: this.rowRef(log),
                                _isFirstRow: false,
                                _subLotIndex: subLotIndex,
                                _displayNumber: window.SubLotIdentity.subLotNumber(log.receptionNumber, idx),
                                _lotAddress: lotAddress,
                                _cropsDisplay: subLotCropsDisplay,
                                _areaDisplay: subAreaDisplay,
                                _parcelPurpose: window.SoilLogRecord.resolveParcelPurpose(parcel.purpose, log)
                            });
                            subLotIndex++;
                        });
                    }
                });

                if (subLotIndex === 1) {
                    rows.push({
                        ...log, _ref: this.rowRef(log), _isFirstRow: true, _subLotIndex: 1, _displayNumber: log.receptionNumber,
                        _lotAddress: '-', _subLot: '-', _cropsDisplay: '-', _areaDisplay: '-'
                    });
                }
            } else {
                rows.push({
                    ...log, _ref: this.rowRef(log), _isFirstRow: true, _subLotIndex: 1, _displayNumber: log.receptionNumber,
                    _lotAddress: log.lotAddress || '-', _subLot: '-',
                    _cropsDisplay: log.cropsDisplay || '-',
                    _areaDisplay: log.area ? parseFloat(log.area).toLocaleString() : '-'
                });
            }
        });
        return rows;
    }

    // ========================================
    // 페이지네이션
    // ========================================

    renderCurrentPage() {
        if (!this.tableBody) return;
        this.tableBody.innerHTML = '';

        // SAMPL-1-89: 공익직불제 탭이면 전용 컬럼 표시(페이지 이동 시에도 유지)
        this._syncTableModeClasses();

        if (this.currentFlatRows.length === 0) {
            this.updatePaginationUI();
            return;
        }

        const startIndex = (this.currentPage - 1) * this.itemsPerPage;
        const endIndex = Math.min(startIndex + this.itemsPerPage, this.currentFlatRows.length);
        const pageRows = this.currentFlatRows.slice(startIndex, endIndex);

        const fragment = document.createDocumentFragment();
        let prevName = startIndex > 0 ? (this.currentFlatRows[startIndex - 1]?.name || null) : null;

        // SAMPL-1-173: 구분선이 덮을 열 수를 **실제로 그려진 헤더 셀**에서 센다.
        // 예전에는 `gongikOn ? 18 : 19`로 박아 두었는데, 그 계산은 모드별 열
        // (gongik-col·gongik-hide)만 보고 **기본 숨김 열**(우편번호·경지구분)을
        // 세지 않아 실제보다 2 컸다. 눈에 띄지 않은 이유는 남는 colspan을
        // 브라우저가 잘라내기 때문이고(실측: 구분선을 지워도 표 폭 변화 0),
        // 그래서 다음에 열을 건드리는 사람이 낡은 계산을 믿을 위험만 남았다.
        // 루프 밖에서 한 번만 잰다 — 행마다 재면 수백 행에서 그 비용이 드러난다.
        const spanCols = this._visibleColumnCount();
        // 묶음 이름은 필터와 무관하게 전체 목록에서 센다 — 검색으로 일부만 보여도 「묶음 5~7」이 맞아야 한다
        const bundleIndex = window.SampleBundle.indexBundles(this.sampleLogs);

        pageRows.forEach((row) => {
            if (prevName !== null && row.name !== prevName) {
                const separatorTr = document.createElement('tr');
                separatorTr.className = 'farm-separator';
                const separatorTd = document.createElement('td');
                separatorTd.colSpan = spanCols;
                separatorTr.appendChild(separatorTd);
                fragment.appendChild(separatorTr);
            }
            prevName = row.name;

            const isComplete = row.isComplete || false;
            const tr = document.createElement('tr');
            tr.className = isComplete ? 'row-completed' : '';
            const methodText = row.receptionMethod || '-';

            const addressFull = [row.addressRoad || row.address, row.addressDetail].filter(Boolean).join(' ') || '';
            const zipMatch = addressFull.match(/^\((\d{5})\)\s*/);
            const zipcode = zipMatch ? zipMatch[1] : '';
            const addressOnly = zipMatch ? addressFull.replace(zipMatch[0], '') : addressFull;
            const displayAddress = addressOnly && addressOnly !== '-' && typeof SIDO_PATTERN !== 'undefined' && SIDO_PATTERN.test(addressOnly)
                ? addressOnly.replace(SIDO_PATTERN, '') : (addressOnly || '-');

            const combinedNote = row.note?.trim() || '-';

            tr.dataset.id = row._ref;
            // 하위필지(·옛 다필지) 행은 접수 레코드 하나를 펼친 것이라 id가 접수의 id다 (SAMPL-1-203).
            // 그 행에 선택·완료·삭제를 두면 하위 행을 눌러도 접수 전체가 바뀌거나 지워졌다 —
            // 이 세 가지는 접수 첫 행에만 두고, 딸린 행에는 무엇에 딸렸는지 적는다.
            const isAttachedRow = row._isFirstRow === false;
            const ownerTitle = `접수 ${row.receptionNumber}에 딸린 행입니다 — 선택·완료·삭제는 접수 ${row.receptionNumber} 행에서 합니다`;
            if (isAttachedRow) tr.classList.add('attached-row');

            // 체크박스
            const tdCheckbox = document.createElement('td');
            tdCheckbox.className = 'col-checkbox sticky-col';
            if (isAttachedRow) {
                const mark = document.createElement('span');
                mark.className = 'attached-mark';
                mark.textContent = '↳';
                mark.title = ownerTitle;
                tdCheckbox.appendChild(mark);
            } else {
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.className = 'row-checkbox';
                checkbox.dataset.id = row._ref;
                tdCheckbox.appendChild(checkbox);
            }
            tr.appendChild(tdCheckbox);

            // 완료 버튼
            const tdComplete = document.createElement('td');
            tdComplete.className = 'col-complete sticky-col';
            if (isAttachedRow) {
                tdComplete.title = ownerTitle;
            } else {
                const btnComplete = document.createElement('button');
                btnComplete.className = `btn-complete ${isComplete ? 'completed' : ''}`;
                btnComplete.dataset.id = row._ref;
                btnComplete.title = isComplete ? '완료 취소' : '완료';
                btnComplete.textContent = isComplete ? '✔' : '';
                tdComplete.appendChild(btnComplete);
            }
            tr.appendChild(tdComplete);

            // 접수번호
            const tdNumber = document.createElement('td');
            tdNumber.className = 'col-num sticky-col';
            tdNumber.textContent = row._displayNumber;
            const bundle = bundleIndex.get(window.SampleBundle.bundleIdOf(row));
            if (bundle) {
                const badge = document.createElement('span');
                badge.className = 'bundle-badge';
                badge.textContent = `묶음 ${bundle.label}`;
                const rep = bundle.representative?.receptionNumber || '';
                badge.title = `한 시료로 묶음 (${bundle.label}) — 대표번호 ${rep}. 검정결과가 함께 입력됩니다.`;
                tdNumber.appendChild(badge);
            }
            tr.appendChild(tdNumber);

            // SAMPL-1-89: 공익직불제 전용 — 차수 편집 셀 (접수번호 다음, gongik-on일 때만 표시)
            const tdOrder = document.createElement('td');
            tdOrder.className = 'col-order gongik-col sticky-col';
            const orderSelect = document.createElement('select');
            orderSelect.className = 'gongik-order-select';
            orderSelect.dataset.id = row._ref;
            [['1', '1차'], ['2', '2차']].forEach(([val, label]) => {
                const opt = document.createElement('option');
                opt.value = val;
                opt.textContent = label;
                orderSelect.appendChild(opt);
            });
            orderSelect.value = row.gongikOrder || '1';
            tdOrder.appendChild(orderSelect);
            tr.appendChild(tdOrder);

            // 날짜
            const tdDate = document.createElement('td');
            tdDate.className = 'col-date sticky-col';
            tdDate.textContent = row.date;
            tr.appendChild(tdDate);

            // 하위 카테고리
            const tdSubCategory = document.createElement('td');
            tdSubCategory.className = 'col-category sticky-col';
            tdSubCategory.textContent = row.subCategory || '-';
            tr.appendChild(tdSubCategory);

            // 목적
            const tdPurpose = document.createElement('td');
            tdPurpose.className = 'col-purpose sticky-col gongik-hide';
            tdPurpose.textContent = row._parcelPurpose || row.purpose || '-';
            tr.appendChild(tdPurpose);

            // 경지구분 1차
            const tdLandClass1 = document.createElement('td');
            tdLandClass1.className = 'col-landclass1 sticky-col';
            tdLandClass1.textContent = row.landClass1 || LAND_CLASS1_DEFAULT;
            tr.appendChild(tdLandClass1);

            // 성명 (클릭 시 같은 이름 일괄 선택)
            const tdName = document.createElement('td');
            tdName.className = 'col-name sticky-col';
            tdName.dataset.name = row.name;
            tdName.dataset.farmerKey = `${row.name}|${row.phoneNumber || ''}`;
            tdName.textContent = row.name;
            // ⚠️ 폴백 필수 — 이름 없는 레코드에서 `"undefined" 클릭하면...`이 된다
            //    (SAMPL-2-33의 새 테스트가 발견한 **선재** 결함. 이 티켓이 만든 것이 아니다)
            tdName.title = `"${row.name || '-'}" 클릭하면 같은 이름+전화번호 일괄 선택`;
            tr.appendChild(tdName);

            // SAMPL-1-89: 공익직불제 전용 — 경영체등록번호 (성명 다음, gongik-on일 때만 표시)
            const tdBizReg = document.createElement('td');
            tdBizReg.className = 'col-bizreg gongik-col';
            tdBizReg.textContent = row.businessRegNo || '-';
            tr.appendChild(tdBizReg);

            // 우편번호
            const tdZipcode = document.createElement('td');
            tdZipcode.className = 'col-zipcode';
            tdZipcode.textContent = zipcode || '-';
            tr.appendChild(tdZipcode);

            // 주소 (클릭 시 시도 포함 전체 주소 복사)
            const tdAddress = document.createElement('td');
            tdAddress.className = 'col-address';
            tdAddress.textContent = displayAddress;
            if (addressOnly && addressOnly !== '-') {
                const copyAddress = addressOnly.replace(
                    /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(\s)/,
                    (_, sido, sp) => (window.expandSido ? window.expandSido(sido) : sido) + sp
                );
                tdAddress.style.cursor = 'pointer';
                tdAddress.title = '클릭하여 주소 복사';
                tdAddress.addEventListener('click', () => {
                    navigator.clipboard.writeText(copyAddress).then(() => {
                        this.showToast('주소가 복사되었습니다.', 'success');
                    }).catch(() => {
                        this.showToast('주소 복사에 실패했습니다.', 'error');
                    });
                });
            }
            tr.appendChild(tdAddress);

            // 필지 주소 (SAMPL-1-130: 저장값은 시도 포함 유지, 화면 표시에서만 시도 제거)
            const tdLotAddress = document.createElement('td');
            tdLotAddress.className = 'col-lot-address';
            const displayLotAddress = row._lotAddress && typeof SIDO_PATTERN !== 'undefined' && SIDO_PATTERN.test(row._lotAddress)
                ? row._lotAddress.replace(SIDO_PATTERN, '') : row._lotAddress;
            tdLotAddress.textContent = displayLotAddress;
            if (row.addressVerified === false) {
                tdLotAddress.classList.add('address-invalid');
                tdLotAddress.title = '지번 주소가 VWORLD에서 확인되지 않았습니다';
            }
            tr.appendChild(tdLotAddress);

            // 기타주소
            const tdParcelNote = document.createElement('td');
            const parcelNoteText = row.parcels && row.parcels[0] ? (row.parcels[0].note || '-') : '-';
            tdParcelNote.textContent = parcelNoteText;
            tr.appendChild(tdParcelNote);

            // 작물
            const tdCrops = document.createElement('td');
            tdCrops.className = 'text-truncate';
            tdCrops.setAttribute('data-tooltip', row._cropsDisplay);
            tdCrops.textContent = row._cropsDisplay;
            tr.appendChild(tdCrops);

            // 면적
            const tdArea = document.createElement('td');
            tdArea.textContent = row._areaDisplay;
            tr.appendChild(tdArea);

            // 전화번호
            const tdPhone = document.createElement('td');
            tdPhone.textContent = row.phoneNumber && window.SampleUtils?.formatPhoneNumber
                ? (window.SampleUtils.formatPhoneNumber(row.phoneNumber) || row.phoneNumber)
                : (row.phoneNumber || '-');
            tr.appendChild(tdPhone);

            // 수령방법
            const tdMethod = document.createElement('td');
            tdMethod.className = 'col-method gongik-hide';
            tdMethod.textContent = methodText;
            tr.appendChild(tdMethod);

            // 비고
            const tdNote = document.createElement('td');
            tdNote.className = 'col-note gongik-hide';
            tdNote.title = combinedNote;
            const noteDiv = document.createElement('div');
            noteDiv.className = 'note-cell';
            noteDiv.textContent = combinedNote;
            tdNote.appendChild(noteDiv);
            tr.appendChild(tdNote);

            // 우편일자
            const tdMailDate = document.createElement('td');
            tdMailDate.className = 'col-mail-date gongik-hide';
            tdMailDate.textContent = row.mailDate || '-';
            tr.appendChild(tdMailDate);

            // SAMPL-1-89: 공익직불제 전용 — 기준년도 편집 셀 (관리 직전, gongik-on일 때만 표시)
            const tdBaseYear = document.createElement('td');
            tdBaseYear.className = 'col-baseyear gongik-col';
            const baseYearSelect = document.createElement('select');
            baseYearSelect.className = 'gongik-baseyear-select';
            baseYearSelect.dataset.id = row._ref;
            const emptyOpt = document.createElement('option');
            emptyOpt.value = '';
            emptyOpt.textContent = '(선택)';
            baseYearSelect.appendChild(emptyOpt);
            GONGIK_BASE_YEAR_OPTIONS.forEach((val) => {
                const opt = document.createElement('option');
                opt.value = val;
                opt.textContent = val;
                baseYearSelect.appendChild(opt);
            });
            baseYearSelect.value = row.gongikBaseYear || '';
            tdBaseYear.appendChild(baseYearSelect);
            tr.appendChild(tdBaseYear);

            // 액션 버튼
            const tdAction = document.createElement('td');
            // 관리 열은 sticky로 고정한다 (SAMPL-2-35). 클래스가 없으면 고정되지 않아
            // 가로 스크롤 시 화면 밖으로 나간다.
            tdAction.className = 'col-action';
            const actionsDiv = document.createElement('div');
            actionsDiv.className = 'table-actions';
            const btnEdit = document.createElement('button');
            btnEdit.className = 'btn-edit';
            btnEdit.dataset.id = row._ref;
            btnEdit.textContent = '수정';
            actionsDiv.appendChild(btnEdit);
            if (isAttachedRow) {
                btnEdit.title = `접수 ${row.receptionNumber} 전체를 수정합니다 (하위필지는 수정 화면에서 빼거나 고칩니다)`;
            } else {
                const btnDelete = document.createElement('button');
                btnDelete.className = 'btn-delete';
                btnDelete.dataset.id = row._ref;
                btnDelete.textContent = '삭제';
                actionsDiv.appendChild(btnDelete);
            }
            tdAction.appendChild(actionsDiv);
            tr.appendChild(tdAction);
            fragment.appendChild(tr);
        });

        this.tableBody.appendChild(fragment);
        this.updatePaginationUI();
    }

    /**
     * 지워질 접수들에 딸린 하위필지 — `하위필지 2개(5-1, 5-2)`, 없으면 '' (SAMPL-1-203).
     * 하위필지는 접수 레코드 안에 있어 접수를 지우면 말없이 함께 사라진다. 모든 삭제 확인창이 이것을 적는다.
     * 번호는 목록과 같이 필지마다 1부터 센다(flattenLogsForTable).
     */
    subLotsGoingWith(logs) {
        const numbers = (logs || []).filter(Boolean).flatMap(log => (log.parcels || [])
            .flatMap(p => (Array.isArray(p?.subLots) ? p.subLots : [])
                .map((_, si) => window.SubLotIdentity.subLotNumber(log.receptionNumber, si))));
        return numbers.length ? `하위필지 ${numbers.length}개(${numbers.join(', ')})` : '';
    }

    /** 단건 삭제 확인 문구 */
    deleteConfirmText(log) {
        const subs = this.subLotsGoingWith([log]);
        if (!subs) return '정말 삭제하시겠습니까?';
        return `접수 ${log.receptionNumber}을(를) 삭제합니다.\n` +
            `${subs}도 함께 삭제됩니다.\n` +
            '하위필지 하나만 빼려면 [취소] 후 「수정」에서 그 하위필지를 지우세요.';
    }

    updatePaginationUI() {
        const totalItems = this.currentFlatRows.length;
        const startItem = totalItems === 0 ? 0 : (this.currentPage - 1) * this.itemsPerPage + 1;
        const endItem = Math.min(this.currentPage * this.itemsPerPage, totalItems);

        if (this.paginationInfo) {
            this.paginationInfo.textContent = `${totalItems.toLocaleString()}건 중 ${startItem.toLocaleString()}-${endItem.toLocaleString()}`;
        }
        if (this.firstPageBtn) this.firstPageBtn.disabled = this.currentPage === 1;
        if (this.prevPageBtn) this.prevPageBtn.disabled = this.currentPage === 1;
        if (this.nextPageBtn) this.nextPageBtn.disabled = this.currentPage === this.totalPages;
        if (this.lastPageBtn) this.lastPageBtn.disabled = this.currentPage === this.totalPages;
        this.renderPageNumbers();
    }

    renderPageNumbers() {
        if (!this.pageNumbersContainer) return;
        if (this.totalPages <= 1) { this.pageNumbersContainer.innerHTML = ''; return; }
        const maxVisiblePages = 5;
        let startPage = Math.max(1, this.currentPage - Math.floor(maxVisiblePages / 2));
        let endPage = Math.min(this.totalPages, startPage + maxVisiblePages - 1);
        if (endPage - startPage + 1 < maxVisiblePages) {
            startPage = Math.max(1, endPage - maxVisiblePages + 1);
        }
        const fragment = document.createDocumentFragment();
        if (startPage > 1) {
            fragment.appendChild(this.createPageButton(1));
            if (startPage > 2) {
                const ellipsis = document.createElement('span');
                ellipsis.className = 'page-ellipsis';
                ellipsis.textContent = '...';
                fragment.appendChild(ellipsis);
            }
        }
        for (let i = startPage; i <= endPage; i++) {
            fragment.appendChild(this.createPageButton(i));
        }
        if (endPage < this.totalPages) {
            if (endPage < this.totalPages - 1) {
                const ellipsis = document.createElement('span');
                ellipsis.className = 'page-ellipsis';
                ellipsis.textContent = '...';
                fragment.appendChild(ellipsis);
            }
            fragment.appendChild(this.createPageButton(this.totalPages));
        }
        this.pageNumbersContainer.innerHTML = '';
        this.pageNumbersContainer.appendChild(fragment);
    }

    createPageButton(pageNum) {
        const btn = document.createElement('button');
        btn.className = 'page-btn' + (pageNum === this.currentPage ? ' active' : '');
        btn.textContent = pageNum;
        btn.addEventListener('click', () => this.goToPage(pageNum));
        return btn;
    }

    goToPage(page) {
        if (page < 1 || page > this.totalPages || page === this.currentPage) return;
        this.currentPage = page;
        this.renderCurrentPage();
        const tableContainer = document.querySelector('.table-container');
        if (tableContainer) tableContainer.scrollTop = 0;
    }

    // ========================================
    // 자동 저장 관련
    // ========================================

    async autoSaveToFile() {
        const target = await this.prepareAutoSave(); // 확인을 마친 경로·목록 한 묶음 — 빈 목록·남의 백업을 덮지 않게 (SAMPL-1-227)
        if (!target) return false;
        return await SampleUtils.performAutoSave({
            FileAPI: this.FileAPI,
            moduleKey: 'soil',
            data: target.logs,
            path: target.path,
            webFileHandle: this.autoSaveFileHandle,
            log: (...args) => this.log(...args)
        });
    }

    /** 옛 꼬리표를 이관한 레코드에 결과가 있으면 다른 작물 행에 보일 수 있다고 알린다 — 결과는 옮기지 않는다 (SAMPL-1-207 B) */
    async warnLegacyShift(pairs) {
        const year = this.selectedYear;
        try {
            const { maps } = await window.SoilResultRekey.readResults(year);
            if (!this._legacyWarned) this._legacyWarned = new Set();
            const msg = window.SoilResultRekey.legacyShiftMessage(pairs, maps, this._legacyWarned, year);
            if (msg) window.showToast?.(msg, 'warning', 12000);
        } catch (e) {
            (window.logger?.warn || console.warn)('[soil] 옛 배정 이관 결과 확인 실패:', e);
        }
    }

    /** 저장소·파일에서 복원한 기록에 로드 때와 같은 이관(옛 subLotTarget 등)을 건다. 배열을 제자리에서 고친다 */
    restoreSavedLogs(data) {
        let out = data;
        for (const migrate of this.getAdditionalMigrations()) out = migrate(out) || out;
        return out;
    }

    async loadAutoSaveForSelectedYear() {
        if (!window.isElectron || !this.FileAPI?.autoSavePath || this.sampleLogs.length > 0) return;
        const autoSaveData = await window.loadFromAutoSaveFile();
        if (autoSaveData && autoSaveData.length > 0) {
            if (!(await this.restoreFromAutoSave(autoSaveData, (d) => this.restoreSavedLogs(d)))) return;
            this.filterAndRenderLogs();
            if (this.receptionNumberInput) {
                this.receptionNumberInput.value = this.generateNextReceptionNumber();
            }
            this.log(`${this.selectedYear}년 자동 저장 데이터 로드:`, autoSaveData.length, '건');
        }
    }

    // ========================================
    // 헬퍼
    // ========================================

    updateListViewTitle() {
        if (this.listViewTitle) {
            this.listViewTitle.textContent = '토양 접수 목록';
        }
    }

    resetFormKeepReceptionInfo() {
        // 수정 중이면 폼만 비우지 말고 수정 모드(editingId·「수정 완료」 버튼)까지 푼다 — 새 접수 상태로 돌아간다
        if (this.isEditing()) { this.cancelEditMode(); return; }
        const receptionNumber = this.receptionNumberInput?.value;
        const date = this.dateInput?.value;
        this.form.reset();
        // yearSelect 복원: form.reset()이 yearSelect를 첫 옵션(2025)으로 되돌리므로 복원
        { const _yearSelect = document.getElementById('yearSelect'); if (_yearSelect && this.selectedYear) _yearSelect.value = this.selectedYear; }
        // defaultSelected(populateLandClass1Options) 덕에 reset만으로도 농가의뢰로 돌아온다
        if (this.landClass1Select) this.landClass1Select.value = LAND_CLASS1_DEFAULT;
        this.setHeuktoramConsent('N');
        setTimeout(() => {
            if (receptionNumber && this.receptionNumberInput) this.receptionNumberInput.value = receptionNumber;
            if (date && this.dateInput) this.dateInput.value = date;
        }, 10);
    }

    // ========================================
    // Override: setupTypeSpecificEvents - ALL soil-specific event handlers
    // ========================================

    setupTypeSpecificEvents() {
        const self = this;

        // 시료 타입 네비게이션 선택
        const sampleTypeBtns = document.querySelectorAll('.type-btn');
        sampleTypeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                sampleTypeBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.switchView('form');
            });
        });

        // 주소 검색 모듈
        this.addressManager = new window.AddressManager({
            searchBtn: document.getElementById('searchAddressBtn'),
            postcodeInput: this.addressPostcode,
            roadInput: this.addressRoad,
            detailInput: this.addressDetail,
            hiddenInput: this.addressHidden,
            modal: document.getElementById('addressModal'),
            closeBtn: document.getElementById('closeAddressModal'),
            container: document.getElementById('daumPostcodeContainer')
        });

        // 빈 상태 버튼
        const btnGoForm = document.querySelector('.btn-go-form');
        if (btnGoForm) btnGoForm.addEventListener('click', () => this.switchView('form'));

        const btnAddParcelEmpty = document.querySelector('.btn-add-parcel-empty');
        if (btnAddParcelEmpty) btnAddParcelEmpty.addEventListener('click', () => this.addParcel());

        // 구분 변경 시 접수번호 업데이트 (수정 모드에서는 원본 접수번호 유지)
        if (this.subCategorySelect) {
            this.subCategorySelect.addEventListener('change', (e) => {
                const isFill = e.target.value === '성토';
                if (this.receptionNumberInput && !this.isEditing()) {
                    this.receptionNumberInput.value = isFill
                        ? this.generateNextFillReceptionNumber()
                        : this.generateNextReceptionNumber();
                }
                this.updateParcelCardsMode(isFill);
            });
        }

        // 경지구분 1차 변경 시 접수번호를 해당 분류 기준으로 재추천 (수정 모드 제외)
        if (this.landClass1Select) {
            this.landClass1Select.addEventListener('change', () => {
                if (this.receptionNumberInput && !this.isEditing()) {
                    const isFill = this.subCategorySelect?.value === '성토';
                    this.receptionNumberInput.value = isFill
                        ? this.generateNextFillReceptionNumber()
                        : this.generateNextReceptionNumber();
                }
            });
        }

        // 초기 필지 1개 추가
        this.addParcel();

        // 접수번호 변경 시 모든 필지 번호 업데이트
        if (this.receptionNumberInput) {
            this.receptionNumberInput.addEventListener('input', () => this.updateAllParcelNumbers());
        }

        // 필지 추가 버튼
        if (this.addParcelBtn) {
            this.addParcelBtn.addEventListener('click', () => this.addParcel());
        }

        // 한 시료 묶음 (SAMPL-1-200)
        document.querySelectorAll('input[name="sampleBundleMode"]').forEach(radio => {
            radio.addEventListener('change', (e) => {
                if (e.target.checked) this.setBundleMode(e.target.value);
            });
        });
        if (this.parcelsContainer) {
            this.parcelsContainer.addEventListener('change', (e) => {
                if (!e.target.classList.contains('parcel-bundle-select')) return;
                const parcel = this.parcels.find(p => p.id === e.target.dataset.id);
                if (parcel) parcel.bundleNo = parseInt(e.target.value, 10) || 0;
            });
        }

        // 필지 컨테이너 이벤트 위임
        if (this.parcelsContainer) {
            this.parcelsContainer.addEventListener('click', (e) => {
                const target = e.target;
                if (target.classList.contains('btn-remove-parcel')) {
                    this.removeParcel(target.dataset.id);
                }
                if (target.classList.contains('btn-add-sub-lot-icon')) {
                    const parcelId = target.dataset.id;
                    const input = document.querySelector(`.sub-lot-input[data-id="${parcelId}"]`);
                    const value = input.value.trim();
                    if (value) {
                        const parcel = this.parcels.find(p => p.id === parcelId);
                        // ⚠️ 주소가 작물 배정의 식별자다 (SAMPL-1-159). 중복을 허용하면
                        //    둘 중 하나를 지웠을 때 그쪽을 가리켰던 작물이 **조용히 남은 쪽으로**
                        //    옮겨간다. 사용자는 알 수 없으므로 입력 시점에 막는다.
                        const check = window.SubLotIdentity.canAdd(value, parcel.subLots);
                        if (!check.ok) {
                            this.showToast(check.reason, 'warning');
                            return;
                        }
                        parcel.subLots.push({ lotAddress: value, crops: [] });
                        this.updateSubLotsDisplay(parcelId);
                        this.updateParcelSummary(parcelId);
                        this.updateParcelsData();
                        input.value = '';
                    }
                }
                if (target.classList.contains('remove-sub-lot')) {
                    const subLotIndex = parseInt(target.dataset.index, 10);
                    const container = target.closest('.sub-lots-container');
                    const parcelId = container.id.replace('subLots-', '');
                    const parcel = this.parcels.find(p => p.id === parcelId);
                    // 🚨 하위필지를 지우면 **그 안의 작물이 함께 사라진다.**
                    //    배정이 꼬리표뿐이던 시절에는 작물이 늘 `parcel.crops`에 있어서
                    //    이 splice가 주소만 지웠다. 이제 배정은 실제 이동이라
                    //    (SAMPL-1-161) 담당자가 입력한 작물이 여기서 소멸한다.
                    //    → 지우기 전에 상위 필지로 **되돌려 놓는다.** 배정을 잃는 것과
                    //      작물을 잃는 것은 다르다.
                    const removed = parcel.subLots[subLotIndex];
                    const rescued = (removed && typeof removed === 'object' && Array.isArray(removed.crops))
                        ? removed.crops : [];
                    if (rescued.length > 0) parcel.crops = [...parcel.crops, ...rescued];
                    parcel.subLots.splice(subLotIndex, 1);
                    this.updateSubLotsDisplay(parcelId);
                    this.updateParcelSummary(parcelId);
                    // ⚠️ `updateParcelsData()`가 배정을 '전체'로 정리하는데, 예전에는
                    //    작물 목록을 다시 그리지 않아 **배지가 옛 값을 계속 보여줬다** —
                    //    손실 사실이 화면에 감춰졌다 (적대적 검증 실측).
                    const cleaned = window.SubLotIdentity.normalizeParcels(this.parcels);
                    // 되돌린 작물이 첫 번째 자리에 올 수도 있으므로 인라인 입력칸도 맞춘다
                    this.syncFirstCropInputs(parcelId);
                    this.updateCropsAreaDisplay(parcelId);
                    this.updateParcelsData();
                    if (rescued.length > 0) {
                        this.showToast(`하위필지를 지우고 작물 ${rescued.length}건을 상위 필지로 되돌렸습니다.`, 'warning');
                    } else if (cleaned > 0) {
                        this.showToast(`하위필지 삭제로 작물 ${cleaned}건의 배정을 '전체'로 되돌렸습니다.`, 'warning');
                    }
                }
                if (target.classList.contains('btn-add-sublot-crop')) {
                    this.openSubLotCropModal(target.dataset.parcelId, parseInt(target.dataset.sublotIndex, 10));
                }
                if (target.classList.contains('remove-sublot-crop')) {
                    const subLotIndex = parseInt(target.dataset.sublotIndex, 10);
                    const cropIndex = parseInt(target.dataset.cropIndex, 10);
                    const container = target.closest('.sub-lots-container');
                    const parcelId = container.id.replace('subLots-', '');
                    const parcel = this.parcels.find(p => p.id === parcelId);
                    if (parcel.subLots[subLotIndex] && parcel.subLots[subLotIndex].crops) {
                        parcel.subLots[subLotIndex].crops.splice(cropIndex, 1);
                        this.updateSubLotsDisplay(parcelId);
                        this.updateParcelSummary(parcelId);
                        this.updateParcelsData();
                    }
                }
                if (target.classList.contains('btn-add-crop-area') || target.classList.contains('btn-add-crop-compact')) {
                    this.openCropAreaModal(target.dataset.id);
                }
                if (target.classList.contains('remove-crop-area')) {
                    const item = target.closest('.crop-area-item');
                    const container = target.closest('.crops-area-container');
                    if (!container) return;
                    const parcelId = container.id.replace('cropsArea-', '');
                    const index = parseInt(item.dataset.index, 10);
                    const parcel = this.parcels.find(p => p.id === parcelId);
                    if (parcel && parcel.crops[index]) {
                        parcel.crops.splice(index, 1);
                        this.updateCropsAreaDisplay(parcelId);
                        this.updateParcelSummary(parcelId);
                        this.updateParcelsData();
                    }
                }
                // 산 필지 토글 버튼 (한 번 누르면 ON, 다시 누르면 OFF)
                const mountainBtn = target.closest('.mountain-btn');
                if (mountainBtn) {
                    e.preventDefault();
                    const parcelId = mountainBtn.dataset.id;
                    const next = mountainBtn.dataset.active !== 'true';
                    const parcel = this.parcels.find(p => p.id === parcelId);
                    if (parcel) { parcel.isMountain = next; this.updateParcelsData(); }
                    this.applyMountainToggleStyle(parcelId, next);
                }
            });

            this.parcelsContainer.addEventListener('input', (e) => {
                if (e.target.classList.contains('lot-address-input')) {
                    const parcelId = e.target.dataset.id;
                    const parcel = this.parcels.find(p => p.id === parcelId);
                    parcel._tempLotAddress = e.target.value;
                    parcel.lotAddress = e.target.value;
                    this.updateParcelsData();
                }
                if (e.target.classList.contains('area-direct-input')) {
                    this.updateFirstCrop(e.target.dataset.id);
                }
                if (e.target.classList.contains('parcel-note-input')) {
                    const parcelId = e.target.dataset.id;
                    const parcel = this.parcels.find(p => p.id === parcelId);
                    if (parcel) { parcel.note = e.target.value; this.updateParcelsData(); }
                }
            });

            this.parcelsContainer.addEventListener('blur', (e) => {
                if (e.target.classList.contains('parcel-note-input')) {
                    const parcel = this.parcels.find(p => p.id === e.target.dataset.id);
                    if (parcel) { parcel.note = e.target.value; this.updateParcelsData(); }
                }
                if (e.target.classList.contains('lot-address-input')) {
                    const parcel = this.parcels.find(p => p.id === e.target.dataset.id);
                    if (parcel) { parcel.lotAddress = e.target.value.trim(); this.updateParcelsData(); }
                }
            }, true);

            this.parcelsContainer.addEventListener('keypress', (e) => {
                if (e.target.classList.contains('sub-lot-input') && e.key === 'Enter') {
                    e.preventDefault();
                    const addBtn = document.querySelector(`.btn-add-sub-lot-icon[data-id="${e.target.dataset.id}"]`);
                    if (addBtn) addBtn.click();
                }
            });
        }

        // 작물 모달 이벤트
        if (this.closeCropAreaModalBtn) this.closeCropAreaModalBtn.addEventListener('click', () => this.closeCropAreaModalFn());
        if (this.cancelCropAreaBtn) this.cancelCropAreaBtn.addEventListener('click', () => this.closeCropAreaModalFn());
        if (this.cropAreaModal) {
            const overlay = this.cropAreaModal.querySelector('.modal-overlay');
            if (overlay) overlay.addEventListener('click', () => this.closeCropAreaModalFn());
        }
        if (this.addCropAreaBtn) this.addCropAreaBtn.addEventListener('click', () => {
            this.tempCropAreas.push({ name: '', area: '', code: '' });
            this.renderCropAreaModal();
        });
        if (this.confirmCropAreaBtn) this.confirmCropAreaBtn.addEventListener('click', () => this.confirmCropArea());

        // 테이블 이벤트 위임
        if (this.tableBody) {
            this.tableBody.addEventListener('click', (e) => {
                const completeBtn = e.target.closest('.btn-complete');
                if (completeBtn) {
                    const id = completeBtn.dataset.id;
                    const log = this.findLog(id);
                    if (log) {
                        const newCompletedStatus = !log.isComplete;
                        // 본필지+하위필지 연동: 첫 번째 '-' 앞 숫자로 그룹핑
                        // 503, 503-1, 503-2 → 모두 baseNumber '503'으로 같은 그룹
                        // 성토(F접두사)·경지구분이 다르면 번호가 같아도 별개 그룹 (SAMPL-1-178)
                        const relatedLogs = window.ReceptionGroup.findRelatedLogs(this.sampleLogs, log);
                        relatedLogs.forEach(relatedLog => {
                            relatedLog.isComplete = newCompletedStatus;
                            relatedLog.updatedAt = new Date().toISOString();
                            const relatedRows = this.tableBody.querySelectorAll(`tr[data-id="${CSS.escape(this.rowRef(relatedLog))}"]`);
                            relatedRows.forEach(relatedRow => {
                                // 딸린 행(하위필지)에는 버튼이 없지만 색은 같이 바뀌어야 한다
                                relatedRow.classList.toggle('row-completed', newCompletedStatus);
                                const relatedButton = relatedRow?.querySelector('.btn-complete');
                                if (relatedButton) {
                                    relatedButton.classList.toggle('completed', newCompletedStatus);
                                    relatedButton.textContent = newCompletedStatus ? '✔' : '';
                                    relatedButton.title = newCompletedStatus ? '완료 취소' : '완료';
                                }
                            });
                        });
                        if (!this.saveLogs()) return; // 목록은 되돌려 다시 그렸다
                        this.firebaseSaveRecords(relatedLogs); // 완료 상태 변경분만 저장
                        const count = relatedLogs.length;
                        if (newCompletedStatus) {
                            this.showToast(count > 1 ? `${count}개 시료가 완료 처리되었습니다` : '완료 처리되었습니다', 'success');
                        } else {
                            this.showToast(count > 1 ? `${count}개 시료가 완료 취소되었습니다` : '완료 취소되었습니다', 'success');
                        }
                    } else {
                        // 배지를 눌렀는데 아무 일도 안 일어나는 조용한 실패 방지 (SAMPL-1-148)
                        this.notifyEditTargetMissing('toggleComplete', { requestedId: id });
                    }
                }

                const deleteBtn = e.target.closest('.btn-delete');
                if (deleteBtn) {
                    const id = deleteBtn.dataset.id;
                    const targetLog = this.findLog(id);

                    // 한 시료 묶음 (SAMPL-1-200)은 그룹보다 먼저 묻는다 — 묶음 전체 / 이 번호만 / 취소
                    const bundleId = window.SampleBundle.bundleIdOf(targetLog);
                    const bundleMembers = window.SampleBundle.membersOf(this.sampleLogs, bundleId);
                    if (targetLog && bundleMembers.length > 1) {
                        this.confirmBundleDelete(targetLog, bundleMembers);
                        return;
                    }

                    if (targetLog?.groupId) {
                        const groupLogs = this.sampleLogs.filter(log => log.groupId === targetLog.groupId);

                        if (groupLogs.length > 1) {
                            const baseNumber = (targetLog.receptionNumber || '').split('-')[0];
                            const numbers = groupLogs.map(l => l.receptionNumber).join(', ');
                            // 두 갈래 모두 지운다 — 갈래마다 함께 지워질 하위필지를 적는다
                            const withSubs = (logs) => { const t = this.subLotsGoingWith(logs); return t ? ` — ${t} 포함` : ''; };
                            const choice = confirm(
                                `같은 접수 그룹(${numbers})이 ${groupLogs.length}건 있습니다.\n` +
                                `[확인] 그룹 전체 삭제 (삭제 후 ${baseNumber}번으로 재입력 가능)${withSubs(groupLogs)}\n` +
                                `[취소] 이 항목만 삭제${withSubs([targetLog])}`
                            );

                            if (choice) {
                                this.deleteGroup(targetLog.groupId, baseNumber);
                            } else if (confirm(this.deleteConfirmText(targetLog))) {
                                // 취소·Esc 도 이 갈래로 오므로 한 번 더 확인해야 삭제를 물릴 수 있다
                                this.deleteSample(id, targetLog.receptionNumber);
                            }
                            return;
                        }
                    }

                    if (confirm(this.deleteConfirmText(targetLog))) {
                        this.deleteSample(id, targetLog?.receptionNumber);
                    }
                }

                const editBtn = e.target.closest('.btn-edit');
                if (editBtn) {
                    this.editSample(editBtn.dataset.id);
                }
            });

            // 체크박스 이벤트
            this.tableBody.addEventListener('change', (e) => {
                if (e.target.classList.contains('row-checkbox')) {
                    this.updateSelectAllState();
                    this.updateSelectedCount();
                    return;
                }
                // SAMPL-1-89: 공익직불제 전용 — 차수/기준년도 행별 인라인 편집
                const isOrder = e.target.classList.contains('gongik-order-select');
                const isBaseYear = e.target.classList.contains('gongik-baseyear-select');
                if (isOrder || isBaseYear) {
                    const id = e.target.dataset.id;
                    const log = this.findLog(id);
                    if (log) {
                        const val = e.target.value;
                        if (isOrder) log.gongikOrder = val;
                        else log.gongikBaseYear = val;
                        log.updatedAt = new Date().toISOString();
                        if (!this.persistRecords([log])) return; // 로컬 + Firebase 동기화 — 실패면 목록을 되돌려 다시 그렸다
                        // 같은 log가 여러 행(필지)으로 펼쳐진 경우 형제 select 값 동기화
                        const cls = isOrder ? 'gongik-order-select' : 'gongik-baseyear-select';
                        this.tableBody.querySelectorAll(`.${cls}[data-id="${CSS.escape(this.rowRef(log))}"]`).forEach(sel => {
                            if (sel !== e.target) sel.value = val;
                        });
                    } else {
                        // 차수/기준년도를 골랐는데 반영되지 않는 조용한 실패 방지 (SAMPL-1-148)
                        this.notifyEditTargetMissing('gongikInlineEdit', { requestedId: id });
                    }
                }
            });
        }

        // 전체 선택 체크박스
        if (this.selectAllCheckbox) {
            this.selectAllCheckbox.addEventListener('change', (e) => {
                const isChecked = e.target.checked;
                const rowCheckboxes = this.tableBody.querySelectorAll('.row-checkbox');
                rowCheckboxes.forEach(cb => { cb.checked = isChecked; });
                this.updateSelectedCount();
            });
        }

        // 성명 클릭 시 같은 이름 일괄 선택
        if (this.tableBody) {
            this.tableBody.addEventListener('click', (e) => {
                const nameCell = e.target.closest('.col-name');
                if (nameCell && nameCell.dataset.farmerKey) {
                    this.selectByName(nameCell.dataset.farmerKey);
                }
            });
        }

        // 전역 등록
        window.getSelectedIds = () => this.getSelectedIds();

        // 전체 보기/기본 보기 토글
        const viewToggleBtn = document.getElementById('viewToggleBtn');
        if (viewToggleBtn) {
            viewToggleBtn.addEventListener('click', () => {
                this.isFullView = !this.isFullView;
                const toggleText = viewToggleBtn.querySelector('.toggle-text');
                const toggleIcon = viewToggleBtn.querySelector('.toggle-icon');
                if (this.isFullView) {
                    if (this.logTable) this.logTable.classList.add('full-view');
                    if (toggleText) toggleText.textContent = '기본 보기';
                    if (toggleIcon) toggleIcon.textContent = '👁️‍🗨️';
                    viewToggleBtn.classList.add('active');
                } else {
                    if (this.logTable) this.logTable.classList.remove('full-view');
                    if (toggleText) toggleText.textContent = '전체 보기';
                    if (toggleIcon) toggleIcon.textContent = '👁️';
                    viewToggleBtn.classList.remove('active');
                }
                // SAMPL-1-173: 이 토글은 다시 그리지 않고 클래스만 바꾼다. 숨어 있던
                // 열이 되살아나므로 이미 그려진 구분선의 colSpan을 여기서 맞춘다.
                this._syncSeparatorColSpan();
            });
        }

        // 검색 모달
        const openSearchModalBtn = document.getElementById('openSearchModalBtn');
        const closeSearchModalBtn = document.getElementById('closeSearchModal');
        const searchDateFromInput = document.getElementById('searchDateFromInput');
        const searchDateToInput = document.getElementById('searchDateToInput');
        const searchNameInput = document.getElementById('searchNameInput');
        const searchReceptionFromInput = document.getElementById('searchReceptionFromInput');
        const searchReceptionToInput = document.getElementById('searchReceptionToInput');
        const searchLotInput = document.getElementById('searchLotInput');
        const clearSearchDateBtn = document.getElementById('clearSearchDate');
        const clearSearchReceptionBtn = document.getElementById('clearSearchReception');
        const clearSearchLotBtn = document.getElementById('clearSearchLot');
        const resetSearchBtn = document.getElementById('resetSearchBtn');
        const applySearchBtn = document.getElementById('applySearchBtn');

        const purposeFilter = document.getElementById('purposeFilter');
        if (purposeFilter) {
            purposeFilter.addEventListener('change', (e) => {
                this.currentSearchFilter.purpose = e.target.value;
                this.filterAndRenderLogs();
            });
        }

        const landClass1Tab = this.landClass1Tab || document.getElementById('landClass1Tab');
        if (landClass1Tab) {
            landClass1Tab.addEventListener('change', (e) => {
                this.currentSearchFilter.landClass1 = e.target.value;
                this.filterAndRenderLogs();
            });
        }

        // SAMPL-1-89: 공익직불제 일괄 적용 바 — 기준년도 옵션 채우기 + 적용 버튼
        const gbBaseYear = document.getElementById('gongikBulkBaseYear');
        if (gbBaseYear) {
            gbBaseYear.innerHTML = '<option value="">기준년도(선택)</option>'
                + GONGIK_BASE_YEAR_OPTIONS.map(v => `<option value="${v}">${v}</option>`).join('');
        }
        const gbApplyBtn = document.getElementById('gongikBulkApplyBtn');
        if (gbApplyBtn) gbApplyBtn.addEventListener('click', () => this.applyGongikBulk());

        const completedFilter = document.getElementById('completedFilter');
        if (completedFilter) {
            completedFilter.addEventListener('change', (e) => {
                this.currentSearchFilter.completed = e.target.value;
                this.filterAndRenderLogs();
            });
        }

        if (openSearchModalBtn) {
            openSearchModalBtn.addEventListener('click', () => {
                if (searchDateFromInput) searchDateFromInput.value = this.currentSearchFilter.dateFrom;
                if (searchDateToInput) searchDateToInput.value = this.currentSearchFilter.dateTo;
                if (searchNameInput) searchNameInput.value = this.currentSearchFilter.name;
                if (searchReceptionFromInput) searchReceptionFromInput.value = this.currentSearchFilter.receptionFrom;
                if (searchReceptionToInput) searchReceptionToInput.value = this.currentSearchFilter.receptionTo;
                if (searchLotInput) searchLotInput.value = this.currentSearchFilter.lot;
                if (this.listSearchModal) this.listSearchModal.classList.remove('hidden');
                if (searchNameInput) searchNameInput.focus();
            });
        }

        const closeSearchModal = () => { if (this.listSearchModal) this.listSearchModal.classList.add('hidden'); };
        if (closeSearchModalBtn) closeSearchModalBtn.addEventListener('click', closeSearchModal);
        if (this.listSearchModal) {
            const overlay = this.listSearchModal.querySelector('.modal-overlay');
            if (overlay) overlay.addEventListener('click', closeSearchModal);
        }

        if (clearSearchDateBtn) clearSearchDateBtn.addEventListener('click', () => {
            if (searchDateFromInput) searchDateFromInput.value = '';
            if (searchDateToInput) searchDateToInput.value = '';
        });
        if (clearSearchReceptionBtn) clearSearchReceptionBtn.addEventListener('click', () => {
            if (searchReceptionFromInput) searchReceptionFromInput.value = '';
            if (searchReceptionToInput) searchReceptionToInput.value = '';
        });
        if (clearSearchLotBtn) clearSearchLotBtn.addEventListener('click', () => {
            if (searchLotInput) searchLotInput.value = '';
        });

        if (resetSearchBtn) {
            resetSearchBtn.addEventListener('click', () => {
                if (searchDateFromInput) searchDateFromInput.value = '';
                if (searchDateToInput) searchDateToInput.value = '';
                if (searchNameInput) searchNameInput.value = '';
                if (searchReceptionFromInput) searchReceptionFromInput.value = '';
                if (searchReceptionToInput) searchReceptionToInput.value = '';
                if (searchLotInput) searchLotInput.value = '';
                if (purposeFilter) purposeFilter.value = '';
                if (completedFilter) completedFilter.value = 'incomplete';
                // 경지구분 1차 탭은 별도 필터이므로 고급검색 초기화 시 유지
                this.currentSearchFilter = { dateFrom: '', dateTo: '', name: '', receptionFrom: '', receptionTo: '', lot: '', purpose: '', landClass1: this.currentSearchFilter.landClass1 || '', completed: 'incomplete' };
                this.filterAndRenderLogs();
                closeSearchModal();
            });
        }

        if (applySearchBtn) {
            applySearchBtn.addEventListener('click', () => {
                this.currentSearchFilter.dateFrom = searchDateFromInput?.value || '';
                this.currentSearchFilter.dateTo = searchDateToInput?.value || '';
                this.currentSearchFilter.name = (searchNameInput?.value || '').toLowerCase();
                this.currentSearchFilter.receptionFrom = searchReceptionFromInput?.value || '';
                this.currentSearchFilter.receptionTo = searchReceptionToInput?.value || '';
                this.currentSearchFilter.lot = (searchLotInput?.value || '').toLowerCase();
                this.filterAndRenderLogs();
                closeSearchModal();
            });
        }

        const searchInputs = [searchNameInput, searchReceptionFromInput, searchReceptionToInput, searchLotInput];
        searchInputs.forEach(input => {
            if (input) {
                input.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' && applySearchBtn) applySearchBtn.click();
                });
            }
        });

        // 라벨 인쇄
        const btnLabelPrint = document.getElementById('btnLabelPrint');
        if (btnLabelPrint) {
            btnLabelPrint.addEventListener('click', () => {
                const selectedIds = this.getSelectedIds();
                if (selectedIds.length === 0) {
                    if (this.sampleLogs.length === 0) { alert('인쇄할 데이터가 없습니다.'); return; }
                    if (!confirm(`선택된 항목이 없습니다.\n전체 ${this.sampleLogs.length}건을 라벨 인쇄하시겠습니까?`)) return;
                    this.openLabelPrintWithData(this.sampleLogs);
                } else {
                    const selectedLogs = this.sampleLogs.filter(log => selectedIds.includes(this.rowRef(log)));
                    this.openLabelPrintWithData(selectedLogs);
                }
            });
        }

        // 일괄 완료
        const btnBulkComplete = document.getElementById('btnBulkComplete');
        if (btnBulkComplete) {
            btnBulkComplete.addEventListener('click', () => {
                const selectedIds = this.getSelectedIds();
                if (selectedIds.length === 0) { alert('완료 처리할 항목을 선택해주세요.'); return; }

                // 연관 접수번호(같은 base 번호) 포함한 실제 처리 대상 사전 계산
                // 성토(F접두사)·경지구분이 다르면 분리하여 그룹핑 (순수 로직 위임)
                const targetIds = window.ReceptionGroup.computeBulkTargetIds(this.sampleLogs, selectedIds, l => this.rowRef(l));
                // 선택 대상이 모두 완료 상태면 → 일괄 해제, 아니면 → 일괄 완료
                const allComplete = [...targetIds].every(id => {
                    const log = this.findLog(id);
                    return log?.isComplete === true;
                });
                const newStatus = !allComplete;
                const actionLabel = newStatus ? '완료 처리' : '완료 해제';

                const extraCount = targetIds.size - selectedIds.length;
                const confirmMsg = extraCount > 0
                    ? `선택한 ${selectedIds.length}건 + 연관 접수번호 ${extraCount}건 포함\n총 ${targetIds.size}건을 ${actionLabel}하시겠습니까?`
                    : `선택한 ${selectedIds.length}건을 ${actionLabel}하시겠습니까?`;
                if (!confirm(confirmMsg)) return;

                const now = new Date().toISOString();
                const changedLogs = [];
                this.sampleLogs.forEach(log => {
                    if (targetIds.has(this.rowRef(log))) {
                        log.isComplete = newStatus;
                        log.updatedAt = now;
                        changedLogs.push(log);
                    }
                });
                if (!this.saveLogs()) return;
                this.firebaseSaveRecords(changedLogs);
                this.filterAndRenderLogs();
                if (this.selectAllCheckbox) { this.selectAllCheckbox.checked = false; this.selectAllCheckbox.indeterminate = false; }
                this.updateSelectedCount();

                // 현재 완료여부 필터에 의해 처리 대상이 목록에서 즉시 숨겨지는 경우 안내
                const filterValue = document.getElementById('completedFilter')?.value;
                const hiddenByFilter = (filterValue === 'incomplete' && newStatus === true)
                    || (filterValue === 'completed' && newStatus === false);
                const hiddenNote = hiddenByFilter
                    ? ` ("${filterValue === 'incomplete' ? '미완료' : '완료'}" 필터로 인해 목록에서 숨겨짐)`
                    : '';
                this.showToast(`${changedLogs.length}건이 ${actionLabel}되었습니다.${hiddenNote}`, 'success');
            });
        }

        // 선택 삭제
        const btnBulkDelete = document.getElementById('btnBulkDelete');
        if (btnBulkDelete) {
            btnBulkDelete.addEventListener('click', () => {
                const selectedIds = this.getSelectedIds();
                if (selectedIds.length === 0) { alert('삭제할 항목을 선택해주세요.'); return; }
                const bulkSubs = this.subLotsGoingWith(this.sampleLogs.filter(log => selectedIds.includes(this.rowRef(log))));
                if (!confirm(`선택한 ${selectedIds.length}건을 삭제하시겠습니까?\n` +
                    (bulkSubs ? `${bulkSubs}도 함께 삭제됩니다.\n` : '') +
                    '삭제 후 복구할 수 없습니다.')) return;
                const removedBundles = this.sampleLogs
                    .filter(log => selectedIds.includes(this.rowRef(log)))
                    .map(log => window.SampleBundle.bundleIdOf(log));
                this.sampleLogs = this.sampleLogs.filter(log => !selectedIds.includes(this.rowRef(log)));
                const dissolved = this.dissolveTrivialBundles(removedBundles);
                if (!this.saveLogs()) return;
                this.firebaseDeleteRecords(selectedIds);
                if (dissolved.length) this.firebaseSaveRecords(dissolved);
                this.filterAndRenderLogs();
                if (this.selectAllCheckbox) { this.selectAllCheckbox.checked = false; this.selectAllCheckbox.indeterminate = false; }
                this.updateSelectedCount();
                this._cancelEditIfDeleted(selectedIds);
                this.showToast(`${selectedIds.length}건이 삭제되었습니다.`, 'success');
            });
        }

        // 일괄 우편발송일자
        const btnBulkMailDate = document.getElementById('btnBulkMailDate');
        const closeMailDateModal = document.getElementById('closeMailDateModal');
        const cancelMailDateBtn = document.getElementById('cancelMailDateBtn');
        const confirmMailDateBtn = document.getElementById('confirmMailDateBtn');
        const mailDateInput = document.getElementById('mailDateInput');
        const mailDateInfo = document.getElementById('mailDateInfo');

        const closeMailDateModalFn = () => {
            if (this.mailDateModal) this.mailDateModal.classList.add('hidden');
            this.pendingMailDateIds = [];
        };

        if (closeMailDateModal) closeMailDateModal.addEventListener('click', closeMailDateModalFn);
        if (cancelMailDateBtn) cancelMailDateBtn.addEventListener('click', closeMailDateModalFn);
        if (this.mailDateModal) {
            const overlay = this.mailDateModal.querySelector('.modal-overlay');
            if (overlay) overlay.addEventListener('click', closeMailDateModalFn);
        }

        if (confirmMailDateBtn) {
            confirmMailDateBtn.addEventListener('click', () => {
                const inputDate = mailDateInput?.value;
                if (!inputDate) { this.showToast('날짜를 선택해주세요.', 'warning'); return; }
                let updatedCount = 0;
                const changedLogs = [];
                // in-place 갱신: 배열을 새 참조로 교체하지 않고 매칭 log 객체를 제자리에서 수정해
                // 외부 참조 고아화를 방지한다 (saveLogs in-place 취지와 통일)
                this.sampleLogs.forEach(log => {
                    if (this.pendingMailDateIds.includes(this.rowRef(log))) {
                        updatedCount++;
                        log.mailDate = inputDate;
                        log.updatedAt = new Date().toISOString();
                        changedLogs.push(log);
                    }
                });
                if (updatedCount === 0) { // 고른 접수가 다시 읽기 등으로 사라졌다 — 성공으로 닫지 않는다
                    this.notifyEditTargetMissing('mailDate', { requestedIds: this.pendingMailDateIds }, window.BaseSampleManager.PICK_TARGET_MISSING_MESSAGE);
                    closeMailDateModalFn();
                    return;
                }
                if (!this.saveLogs()) return; // 창은 열어 둔다 — 다시 누를 수 있게
                this.firebaseSaveRecords(changedLogs);
                this.filterAndRenderLogs();
                if (this.selectAllCheckbox) { this.selectAllCheckbox.checked = false; this.selectAllCheckbox.indeterminate = false; }
                closeMailDateModalFn();
                this.showToast(`${updatedCount}건의 발송일자가 입력되었습니다.`, 'success');
            });
        }

        if (btnBulkMailDate) {
            btnBulkMailDate.addEventListener('click', () => {
                const selectedIds = this.getSelectedIds();
                if (selectedIds.length === 0) { this.showToast('발송일자를 입력할 항목을 선택해주세요.', 'warning'); return; }
                this.pendingMailDateIds = selectedIds;
                const today = window.BaseSampleManager.today();
                if (mailDateInput) mailDateInput.value = today;
                if (mailDateInfo) mailDateInfo.textContent = `선택한 ${selectedIds.length}건의 우편발송일자를 입력하세요.`;
                if (this.mailDateModal) this.mailDateModal.classList.remove('hidden');
            });
        }

        // 통계
        const btnStatistics = document.getElementById('btnStatistics');
        const closeStatisticsModal = document.getElementById('closeStatisticsModal');
        const closeStatisticsBtn = document.getElementById('closeStatisticsBtn');

        if (btnStatistics) btnStatistics.addEventListener('click', () => this.openStatisticsModal());
        if (closeStatisticsModal) closeStatisticsModal.addEventListener('click', () => { if (this.statisticsModal) this.statisticsModal.classList.add('hidden'); });
        if (closeStatisticsBtn) closeStatisticsBtn.addEventListener('click', () => { if (this.statisticsModal) this.statisticsModal.classList.add('hidden'); });
        if (this.statisticsModal) {
            this.statisticsModal.addEventListener('click', (e) => {
                if (e.target.classList.contains('modal-overlay')) this.statisticsModal.classList.add('hidden');
            });
        }

        // (SAMPL-1-156) 구 작물 모달의 죽은 배선을 제거했다.
        //  - `#openCropModalBtn`은 HTML에 없어 아무 일도 하지 않았다
        //  - 닫기/오버레이 리스너가 _bindCropSearchModal의 것과 중복 등록됐다
        //  - 분류 옵션을 **init 때 한 번만** 만들어, crop-data-loader가 런타임에
        //    CROP_CATEGORIES를 갈아끼우면 옛 분류가 남았다 (이제 열 때마다 다시 만든다)

        // 엑셀 내보내기
        const exportBtn = document.getElementById('exportBtn');
        if (exportBtn) exportBtn.addEventListener('click', () => {
            this.exportToExcel();
        });

        // JSON 저장/불러오기
        const saveJsonBtn = document.getElementById('saveJsonBtn');
        const loadJsonInput = document.getElementById('loadJsonInput');

        SampleUtils.setupJSONSaveHandler({
            buttonElement: saveJsonBtn,
            sampleType: SAMPLE_TYPE,
            getData: () => this.sampleLogs,
            FileAPI: this.FileAPI,
            filePrefix: '시료접수대장',
            showToast: (msg, type) => this.showToast(msg, type)
        });

        SampleUtils.setupJSONLoadHandler({
            inputElement: loadJsonInput,
            getData: () => this.sampleLogs,
            setData: (data, imported) => this.applyImportedLogs(this.restoreSavedLogs(data), imported),
            saveData: () => {
                if (!this.saveLogs()) return false;
                this.firebaseBatchSync();
                return true;
            },
            renderData: () => this.filterAndRenderLogs(),
            showToast: (msg, type) => this.showToast(msg, type),
            deduplicateById: true
        });

        // 자동 저장 설정
        SampleUtils.setupAutoSaveFolderButton({
            moduleKey: 'soil',
            FileAPI: this.FileAPI,
            selectedYear: this.selectedYear,
            getWebFileHandle: () => this.autoSaveFileHandle,
            setWebFileHandle: (handle) => { this.autoSaveFileHandle = handle; },
            autoSaveCallback: () => this.autoSaveToFile(),
            showToast: (msg, type) => this.showToast(msg, type)
        });

        SampleUtils.setupAutoSaveToggle({
            moduleKey: 'soil',
            FileAPI: this.FileAPI,
            getWebFileHandle: () => this.autoSaveFileHandle,
            setWebFileHandle: (handle) => { this.autoSaveFileHandle = handle; },
            autoSaveCallback: () => this.autoSaveToFile(),
            showToast: (msg, type) => this.showToast(msg, type),
            log: (...args) => this.log(...args)
        });

        // 흙토람 내보내기 버튼 (별도 창으로 열기)
        const heuktoramBtn = document.getElementById('heuktoramBtn');
        if (heuktoramBtn) heuktoramBtn.addEventListener('click', () => {
            const selectedIds = this.idsForHandoff(this.getSelectedIds());
            if (!selectedIds) return;
            localStorage.setItem('heuktoram_year', this.selectedYear);
            localStorage.setItem('heuktoram_selected_ids', JSON.stringify(selectedIds));

            const isElectron = window.electronAPI?.isElectron === true;
            if (isElectron) {
                window.electronAPI.openHeuktoram();
            } else {
                const popup = window.open('../heuktoram/index.html', '_blank');
                if (!popup) {
                    window.location.href = '../heuktoram/index.html';
                }
            }

            // H-2: 흙토람 로드 실패 시 잔류 데이터 정리 (5초 후)
            setTimeout(() => {
                localStorage.removeItem('heuktoram_year');
                localStorage.removeItem('heuktoram_selected_ids');
            }, 5000);
        });

        // 엑셀 서식 다운로드 (ExcelImportManager — 서식 버튼 전용, 가져오기는 SoilResultImporter)
        this.initExcelImporter();

        // 전체화면 뷰어
        const openViewerBtn = document.getElementById('openViewerBtn');
        if (openViewerBtn) {
            openViewerBtn.addEventListener('click', () => {
                const viewerWindow = window.open('viewer.html', 'DataViewer', 'width=1400,height=800,scrollbars=yes,resizable=yes');
                if (!viewerWindow) alert('팝업이 차단되었습니다.\n브라우저 설정에서 팝업을 허용해주세요.');
            });
        }

        // 등록 결과 모달 이벤트
        const closeRegistrationModal = document.getElementById('closeRegistrationModal');
        const closeResultBtn = document.getElementById('closeResultBtn');
        const exportResultBtn = document.getElementById('exportResultBtn');
        const editResultBtn = document.getElementById('editResultBtn');

        if (closeRegistrationModal) closeRegistrationModal.addEventListener('click', () => this.closeRegistrationResultModal());
        if (closeResultBtn) closeResultBtn.addEventListener('click', () => this.closeRegistrationResultModal());
        if (this.registrationResultModal) {
            const overlay = this.registrationResultModal.querySelector('.modal-overlay');
            if (overlay) overlay.addEventListener('click', () => this.closeRegistrationResultModal());
        }
        if (editResultBtn) {
            editResultBtn.addEventListener('click', () => {
                if (this.currentRegistrationData) {
                    const dataToEdit = this.currentRegistrationData;
                    this.closeRegistrationResultModal();
                    this.populateFormForEdit(dataToEdit);
                }
            });
        }
        if (exportResultBtn) exportResultBtn.addEventListener('click', () => this.exportRegistrationResult());

        // 지역 선택 모달 이벤트
        const closeRegionModal = document.getElementById('closeRegionModal');
        const cancelRegionSelection = document.getElementById('cancelRegionSelection');
        if (closeRegionModal) closeRegionModal.addEventListener('click', () => this.closeRegionSelectionModal());
        if (cancelRegionSelection) cancelRegionSelection.addEventListener('click', () => this.closeRegionSelectionModal());
        if (this.regionSelectionModal) {
            const overlay = this.regionSelectionModal.querySelector('.modal-overlay');
            if (overlay) overlay.addEventListener('click', () => this.closeRegionSelectionModal());
        }

        // 네비게이션 바 버튼
        if (this.navResetBtn) this.navResetBtn.addEventListener('click', () => this.resetFormKeepReceptionInfo());
        if (this.navSubmitBtn) this.navSubmitBtn.addEventListener('click', () => this.form.requestSubmit());

        // 페이지네이션 이벤트
        if (this.firstPageBtn) this.firstPageBtn.addEventListener('click', () => this.goToPage(1));
        if (this.prevPageBtn) this.prevPageBtn.addEventListener('click', () => this.goToPage(this.currentPage - 1));
        if (this.nextPageBtn) this.nextPageBtn.addEventListener('click', () => this.goToPage(this.currentPage + 1));
        if (this.lastPageBtn) this.lastPageBtn.addEventListener('click', () => this.goToPage(this.totalPages));
        if (this.itemsPerPageSelect) {
            this.itemsPerPageSelect.addEventListener('change', (e) => {
                this.itemsPerPage = parseInt(e.target.value, 10);
                localStorage.setItem('soilItemsPerPage', this.itemsPerPage);
                this.currentPage = 1;
                this.filterAndRenderLogs();
            });
        }

        // ⚠️ 작물 검색 배선은 **맨 마지막**에, 통째로 try/catch 안에 둔다 (SAMPL-1-156).
        //    이 함수는 780줄짜리 단일 배선 블록이고 접수 등록 버튼이 :4424에서 배선된다.
        //    중간에서 예외가 나면 뒤따르는 배선이 하나도 실행되지 않는데,
        //    BaseSampleManager.js:127의 try/catch가 그 예외를 삼켜 화면은 멀쩡해 보인다.
        //    조회 전용 부가기능 때문에 접수 등록이 죽는 일은 없어야 한다.
        try {
            this._bindCropSearchModal();
        } catch (err) {
            (window.logger?.error || console.error)('[작물검색] 배선 실패 — 기능만 비활성화합니다.', err);
            const btn = document.getElementById('cropSearchBtn');
            if (btn) btn.style.display = 'none';
        }
    }

    // ========================================
    // 작물 검색 모달 (SAMPL-1-156) — 조회 전용, 작물명을 클립보드로 복사
    // ========================================

    _bindCropSearchModal() {
        const openBtn = document.getElementById('cropSearchBtn');
        const modal = document.getElementById('cropModal');
        const input = document.getElementById('cropSearchInput');
        const filter = document.getElementById('cropCategoryFilter');
        const listEl = document.getElementById('cropList');
        const countEl = document.getElementById('cropResultCount');
        // ⚠️ 조용한 return이 아니라 **던진다**. 가장 발생 확률이 높은 실패는 마크업 드리프트인데
        //    (id 오타로 #cropModal이 사라짐) return하면 버튼은 멀쩡히 보이면서 눌러도 무반응이고
        //    콘솔에도 아무것도 안 남는다. 호출부 try/catch가 사유를 로그하고 버튼을 숨긴다.
        if (!modal || !listEl) throw new Error('작물 검색 모달 마크업 없음 (#cropModal / #cropList)');

        const escHandler = (e) => { if (e.key === 'Escape') closeModal(); };
        const closeModal = () => {
            modal.classList.add('hidden');
            document.removeEventListener('keydown', escHandler);
            // 포커스를 연 버튼으로 되돌린다 — 안 그러면 Tab 순서가 문서 처음으로 튄다
            openBtn?.focus();
        };

        const render = () => {
            const CS = window.CropSearch;
            if (!CS) {
                // 그냥 return하면 목록·건수가 **직전 상태 그대로** 남아 사용자가 최신이라 오해한다
                listEl.innerHTML = '';
                if (countEl) countEl.textContent = '작물 검색 모듈을 불러오지 못했습니다';
                return;
            }
            // ⚠️ 매번 window.CROP_DATA를 다시 읽는다. 작물 데이터는 3계층(번들→로컬→Firestore)으로
            //    런타임에 교체된다(crop-data-loader.js). 캡처하면 업로드한 목록이 조용히 무시된다.
            const crops = Array.isArray(window.CROP_DATA) ? window.CROP_DATA : [];
            const r = CS.filterCrops(crops, {
                keyword: input ? input.value : '',
                category: filter ? filter.value : '전체',
            });
            listEl.innerHTML = '';
            if (!r.items.length) {
                // 목록 높이가 고정이라(SAMPL-1-157) 안내가 없으면 빈 상자만 남는다
                const empty = document.createElement('li');
                empty.className = 'crop-empty';
                empty.textContent = '조건에 맞는 작물이 없습니다. 검색어나 분류를 바꿔 보세요.';
                listEl.appendChild(empty);
            }
            for (const c of r.items) {
                const li = document.createElement('li');
                li.className = 'crop-row';
                li.dataset.name = c.name || '';
                li.title = '클릭하여 작물명 복사';
                // 마우스 없이도 쓸 수 있어야 한다 — li + click만으로는 키보드 사용자가
                // 작물명을 복사할 방법이 아예 없다 (코드 리뷰 지적)
                li.tabIndex = 0;
                li.setAttribute('role', 'button');
                // ⚠️ textContent만 쓴다. CROP_DATA는 사용자가 올린 .xlsx에서도 온다(SAMPL-1-126).
                const nameEl = document.createElement('span');
                nameEl.className = 'crop-row-name';
                nameEl.textContent = c.name || '';
                const catEl = document.createElement('span');
                catEl.className = 'crop-row-cat';
                catEl.textContent = c.category || '';
                const codeEl = document.createElement('span');
                codeEl.className = 'crop-row-code';
                codeEl.textContent = c.code || '';
                li.append(nameEl, catEl, codeEl);
                listEl.appendChild(li);
            }
            if (countEl) {
                countEl.textContent = r.truncated
                    ? `${r.items.length}개 표시 / 전체 ${r.total}개 — 검색으로 좁혀 주세요`
                    : `${r.total}개 작물`;
            }
        };

        const rebuildCategories = () => {
            if (!filter) return;
            const CS = window.CropSearch;
            const prev = filter.value || '전체';
            const cats = CS
                ? CS.categoriesOf(window.CROP_DATA, window.CROP_CATEGORIES)
                : (Array.isArray(window.CROP_CATEGORIES) ? window.CROP_CATEGORIES : []);
            filter.innerHTML = '';
            const all = document.createElement('option');
            all.value = '전체';
            all.textContent = '전체 카테고리';
            filter.appendChild(all);
            for (const cat of cats) {
                if (cat === '전체') continue;
                const opt = document.createElement('option');
                opt.value = cat;
                opt.textContent = cat;
                filter.appendChild(opt);
            }
            // 고르고 있던 분류는 유지한다 (다시 열었다고 초기화되면 성가시다)
            filter.value = cats.includes(prev) ? prev : '전체';
        };

        const openModal = () => {
            rebuildCategories();
            if (input) input.value = '';
            render();
            modal.classList.remove('hidden');
            document.addEventListener('keydown', escHandler);
            input?.focus();
        };

        if (openBtn) openBtn.addEventListener('click', openModal);
        input?.addEventListener('input', render);
        filter?.addEventListener('change', render);

        // 행 클릭 → 작물명 복사 (대상이 앱 밖의 엑셀이라 폼 채우기가 아니라 복사다)
        const copyFromRow = (li) => {
            const name = li.dataset.name || '';
            if (!name) return;
            // ⚠️ clipboard가 없는 환경에서는 writeText 호출 **자체가 동기 예외**라
            //    아래 .catch()가 돌지 않는다 — 아무 안내 없이 조용히 실패한다.
            //    복사가 전부인 기능이므로 먼저 막고 사유를 알린다.
            if (!navigator.clipboard?.writeText) {
                this.showToast('이 환경에서는 작물명 복사를 쓸 수 없습니다. 이름을 직접 옮겨 적어 주세요.', 'error');
                return;
            }
            navigator.clipboard.writeText(name).then(() => {
                this.showToast(`'${name}' 복사됨 — 엑셀에 붙여넣으세요.`, 'success');
            }).catch(() => {
                this.showToast('작물명 복사에 실패했습니다.', 'error');
            });
        };

        listEl.addEventListener('click', (e) => {
            const li = e.target.closest('li.crop-row');
            if (li) copyFromRow(li);
        });
        listEl.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const li = e.target.closest('li.crop-row');
            if (!li) return;
            e.preventDefault();   // Space가 목록을 스크롤하지 않도록
            copyFromRow(li);
        });

        document.getElementById('closeCropModal')?.addEventListener('click', closeModal);
        document.getElementById('cancelCropSelection')?.addEventListener('click', closeModal);
        modal.querySelector('.modal-overlay')?.addEventListener('click', closeModal);
    }

    // ========================================
    // 엑셀 내보내기
    // ========================================

    exportToExcel() {
        // SAMPL-1-95: 현재 경지구분 탭 기준 데이터로 내보내기 (선택 항목 있으면 그 항목 우선)
        const tabLogs = this.getTabFilteredLogs();
        if (tabLogs.length === 0) { alert('내보낼 데이터가 없습니다.'); return; }
        const selectedIds = this.getSelectedIds();
        const logsToExport = selectedIds.length > 0
            ? tabLogs.filter(log => selectedIds.includes(this.rowRef(log))) : tabLogs;
        if (selectedIds.length > 0) this.showToast(`선택한 ${logsToExport.length}건을 내보냅니다.`, 'info');

        const reversedLogs = [...logsToExport].sort((a, b) => {
            const partsA = (a.receptionNumber || '').replace(/^F/, '').split('-').map(Number);
            const partsB = (b.receptionNumber || '').replace(/^F/, '').split('-').map(Number);
            for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
                const va = partsA[i] || 0;
                const vb = partsB[i] || 0;
                if (va !== vb) return va - vb;
            }
            return 0;
        });
        const excelData = [];
        // 「묶음」 열 (SAMPL-1-200): 묶음 이름('5~7')을 적는다. 가져오기는 같은 값끼리 다시 묶는다.
        // 이름은 내보내는 행이 아니라 **전체 목록**에서 센다 — 일부만 선택해도 묶음 전체 이름이 나온다.
        const bundleIndex = window.SampleBundle.indexBundles(this.sampleLogs);
        const bundleCell = (log) => bundleIndex.get(window.SampleBundle.bundleIdOf(log))?.label || '';

        reversedLogs.forEach(log => {
            const addressParts = parseAddressParts(log.addressRoad || log.address || '');
            const fullAddress = [log.addressRoad, log.addressDetail].filter(Boolean).join(' ') || '-';
            if (log.parcels && log.parcels.length > 0) {
                log.parcels.forEach((parcel) => {
                    const cropsDisplay = parcel.crops && parcel.crops.length > 0
                        ? parcel.crops.map(c => c.name).join(', ') : '-';
                    const totalArea = window.SoilLogRecord.totalAreaM2(parcel.crops);
                    const excelLotAddress = parcel.lotAddress ? (parcel.isMountain ? `${parcel.lotAddress} (산)` : parcel.lotAddress) : '-';
                    excelData.push({
                        '접수번호': log.receptionNumber, '접수일자': log.date, '구분': log.subCategory || '-',
                        '경지구분1차': log.landClass1 || LAND_CLASS1_DEFAULT,
                        '목적(용도)': parcel.purpose || log.purpose || '-', '성명': log.name, '전화번호': log.phoneNumber,
                        '시도': addressParts.sido || '-', '시군구': addressParts.sigungu || '-',
                        '읍면동': addressParts.eupmyeondong || '-', '나머지주소': addressParts.rest || '-',
                        '전체주소': fullAddress, '필지 주소': excelLotAddress, '작물': cropsDisplay,
                        '면적(m²)': totalArea > 0 ? totalArea : '-', '수령 방법': log.receptionMethod || '-',
                        '비고': log.note || '-', '완료여부': log.isComplete ? '완료' : '미완료',
                        '등록일시': log.createdAt ? new Date(log.createdAt).toLocaleString('ko-KR') : '-',
                        '묶음': bundleCell(log)
                    });
                    if (parcel.subLots && parcel.subLots.length > 0) {
                        parcel.subLots.forEach((subLot, sIdx) => {
                            const subLotAddress = typeof subLot === 'string' ? subLot : subLot.lotAddress;
                            const subLotCrops = typeof subLot === 'string' ? [] : (subLot.crops || []);
                            const subLotCropsDisplay = subLotCrops.length > 0 ? subLotCrops.map(c => c.name).join(', ') : '-';
                            const subLotTotalArea = window.SoilLogRecord.totalAreaM2(subLotCrops);
                            excelData.push({
                                '접수번호': window.SubLotIdentity.subLotNumber(log.receptionNumber, sIdx), '접수일자': log.date,
                                '구분': log.subCategory || '-', '경지구분1차': log.landClass1 || LAND_CLASS1_DEFAULT,
                                '목적(용도)': parcel.purpose || log.purpose || '-',
                                '성명': log.name, '전화번호': log.phoneNumber, '시도': addressParts.sido || '-',
                                '시군구': addressParts.sigungu || '-', '읍면동': addressParts.eupmyeondong || '-',
                                '나머지주소': addressParts.rest || '-', '전체주소': fullAddress,
                                '필지 주소': subLotAddress, '작물': subLotCropsDisplay,
                                '면적(m²)': subLotTotalArea > 0 ? subLotTotalArea : '-',
                                '수령 방법': log.receptionMethod || '-', '비고': log.note || '-',
                                '완료여부': log.isComplete ? '완료' : '미완료',
                                '등록일시': log.createdAt ? new Date(log.createdAt).toLocaleString('ko-KR') : '-',
                                '묶음': bundleCell(log)
                            });
                        });
                    }
                });
            } else {
                excelData.push({
                    '접수번호': log.receptionNumber, '접수일자': log.date, '구분': log.subCategory || '-',
                    '경지구분1차': log.landClass1 || LAND_CLASS1_DEFAULT,
                    '목적(용도)': log.purpose || '-', '성명': log.name, '전화번호': log.phoneNumber,
                    '시도': addressParts.sido || '-', '시군구': addressParts.sigungu || '-',
                    '읍면동': addressParts.eupmyeondong || '-', '나머지주소': addressParts.rest || '-',
                    '전체주소': fullAddress, '필지 주소': log.lotAddress || '-',
                    '작물': log.cropsDisplay || '-', '면적(m²)': log.area || '-',
                    '수령 방법': log.receptionMethod || '-', '비고': log.note || '-',
                    '완료여부': log.isComplete ? '완료' : '미완료',
                    '등록일시': log.createdAt ? new Date(log.createdAt).toLocaleString('ko-KR') : '-',
                    '묶음': bundleCell(log)
                });
            }
        });

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(sanitizeExcelData(excelData));
        // 컬럼 순서: 접수번호, 접수일자, 구분, 경지구분1차, 목적(용도), 성명, 전화번호,
        //            시도, 시군구, 읍면동, 나머지주소, 전체주소, 필지 주소, 작물,
        //            면적(m²), 수령 방법, 비고, 완료여부, 등록일시, 묶음(SAMPL-1-200 — 끝에 붙여 기존 열 위치 유지)
        ws['!cols'] = [
            { wch: 14 }, { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 15 },
            { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 25 }, { wch: 30 }, { wch: 15 },
            { wch: 10 }, { wch: 10 }, { wch: 20 }, { wch: 8 }, { wch: 18 }, { wch: 10 }
        ];
        XLSX.utils.book_append_sheet(wb, ws, '시료접수대장');
        const today = new Date().toISOString().slice(0, 10);
        XLSX.writeFile(wb, `토양_접수대장_${today}.xlsx`);
    }

    // ========================================
    // 등록 결과 엑셀 내보내기
    // ========================================

    exportRegistrationResult() {
        if (!this.currentRegistrationData) return;
        const areaText = this.formatAreaWithUnit || window.SampleUtils?.formatAreaWithUnit || ((v) => v);
        const excelData = [];
        excelData.push({ '항목': '접수번호', '내용': this.currentRegistrationData.receptionNumber });
        excelData.push({ '항목': '접수일자', '내용': this.currentRegistrationData.date });
        excelData.push({ '항목': '구분', '내용': this.currentRegistrationData.subCategory || '-' });
        excelData.push({ '항목': '목적 (용도)', '내용': this.currentRegistrationData.purpose || '-' });
        excelData.push({ '항목': '성명', '내용': this.currentRegistrationData.name });
        excelData.push({ '항목': '전화번호', '내용': this.currentRegistrationData.phoneNumber });
        excelData.push({ '항목': '주소', '내용': this.currentRegistrationData.address || '-' });
        excelData.push({ '항목': '수령 방법', '내용': this.currentRegistrationData.receptionMethod || '-' });
        excelData.push({ '항목': '비고', '내용': this.currentRegistrationData.note || '-' });

        if (this.currentRegistrationData.parcels && this.currentRegistrationData.parcels.length > 0) {
            excelData.push({ '항목': '', '내용': '' });
            excelData.push({ '항목': '=== 필지 정보 ===', '내용': '' });
            const bundleLabels = this.currentRegistrationData.bundleLabels || [];
            this.currentRegistrationData.parcels.forEach((parcel, idx) => {
                const view = window.SoilLogRecord.registrationParcelView(
                    parcel, parcel.receptionNumber || this.currentRegistrationData.receptionNumber);
                const cropsText = (crops) => crops.map(c => `${c.name} (${areaText(c.area, c.unit)})`).join(', ');
                excelData.push({
                    '항목': parcel.receptionNumber ? `필지 ${idx + 1} (${parcel.receptionNumber})` : `필지 ${idx + 1}`,
                    '내용': parcel.lotAddress
                });
                // 한 시료 묶음 (SAMPL-1-200)
                if (bundleLabels[idx]) {
                    excelData.push({ '항목': '  묶음', '내용': `묶음 ${parcel.bundleNo || ''} (${bundleLabels[idx]}) — 검정결과 함께` });
                }
                view.crops.forEach(crop => {
                    excelData.push({ '항목': '  작물', '내용': `${crop.name} (${areaText(crop.area, crop.unit)})` });
                });
                view.subLots.forEach(sub => {
                    excelData.push({
                        '항목': `  하위필지 ${sub.number}`,
                        '내용': [sub.lotAddress || '-', cropsText(sub.crops) || '작물 정보 없음'].join(' — ')
                    });
                });
            });
        }

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(sanitizeExcelData(excelData));
        ws['!cols'] = [{ wch: 20 }, { wch: 50 }];
        XLSX.utils.book_append_sheet(wb, ws, '등록결과');
        XLSX.writeFile(wb, `등록결과_${this.currentRegistrationData.receptionNumber}_${this.currentRegistrationData.name}.xlsx`);
        this.showToast('엑셀 파일로 내보내기 완료', 'success');
    }

    // ========================================
    // 엑셀 가져오기 초기화
    // ========================================


    // ========================================
    initExcelImporter() {
        const excelImporter = new ExcelImportManager({
            appFields: [
                { key: 'receptionNumber', label: '접수번호' }, { key: 'date', label: '접수일자' },
                { key: 'subCategory', label: '구분(논/밭)' }, { key: 'purpose', label: '목적(용도)' },
                { key: 'name', label: '성명' }, { key: 'phoneNumber', label: '전화번호' },
                { key: 'address', label: '주소' }, { key: 'lotAddress', label: '필지 주소' },
                { key: 'crop', label: '작물' }, { key: 'area', label: '면적(m2)' },
                { key: 'receptionMethod', label: '수령방법' }, { key: 'note', label: '비고' }
            ],
            autoMapRules: {
                '접수번호': 'receptionNumber', '번호': 'receptionNumber', 'no': 'receptionNumber',
                '접수일자': 'date', '날짜': 'date', '일자': 'date',
                '구분': 'subCategory', '분류': 'subCategory', '논밭': 'subCategory',
                '목적': 'purpose', '용도': 'purpose', '목적(용도)': 'purpose',
                '성명': 'name', '이름': 'name', '의뢰인': 'name', '의뢰자': 'name',
                '전화번호': 'phoneNumber', '연락처': 'phoneNumber', '전화': 'phoneNumber', '휴대폰': 'phoneNumber',
                '주소': 'address', '의뢰인주소': 'address', '자택주소': 'address',
                '필지': 'lotAddress', '필지주소': 'lotAddress', '필지 주소': 'lotAddress',
                '지번': 'lotAddress', '소재지': 'lotAddress', '토지소재지': 'lotAddress',
                '작물': 'crop', '작물명': 'crop', '재배작물': 'crop',
                '면적': 'area', '면적(m²)': 'area', '면적(m2)': 'area', '재배면적': 'area',
                '수령방법': 'receptionMethod', '수령 방법': 'receptionMethod',
                '비고': 'note', '메모': 'note', '참고': 'note'
            },
            templateConfig: {
                headers: ['접수번호', '구분', '목적(용도)', '필지 주소', '작물', '면적(m2)', '비고'],
                sampleRow: ['1', '밭', '일반재배', '봉화군 봉화읍 문단리 224', '고추', '1500', ''],
                colWidths: [{ wch: 10 }, { wch: 8 }, { wch: 12 }, { wch: 35 }, { wch: 12 }, { wch: 12 }, { wch: 20 }],
                sheetName: '토양시료', fileName: '토양_가져오기_서식'
            },
            previewColumns: [
                { key: 'receptionNumber', label: '접수번호' }, { key: 'date', label: '접수일자' },
                { key: 'subCategory', label: '구분' }, { key: 'name', label: '성명' },
                { key: 'lotAddress', label: '필지 주소' }, { key: 'cropsDisplay', label: '작물' },
                { key: 'area', label: '면적(m2)' }, { key: 'note', label: '비고' }
            ],
            getCommonData: () => {
                const groupId = crypto.randomUUID();
                return {
                    date: document.getElementById('importDate').value || window.BaseSampleManager.today(),
                    name: document.getElementById('importName').value.trim(),
                    phone: document.getElementById('importPhone').value.trim(),
                    address: document.getElementById('importAddress').value.trim(),
                    method: document.getElementById('importMethod').value,
                    purpose: document.getElementById('importPurpose').value,
                    groupId, now: new Date().toISOString()
                };
            },
            buildRecord: (getVal, parseExcelDate, common) => {
                const receptionNumber = getVal('receptionNumber') || '';
                const dateVal = getVal('date');
                const date = parseExcelDate(dateVal) || common.date;
                const subCategory = getVal('subCategory') || '밭';
                const purpose = getVal('purpose') || common.purpose;
                const name = getVal('name') || common.name;
                const phoneNumber = getVal('phoneNumber') || common.phone;
                const address = getVal('address') || common.address;
                // 대장 왕복 (SAMPL-1-203): ` (산)`·`고추, 배추`를 addImportedRecord와 같은 규칙으로 되돌린다
                const { lotAddress, isMountain } = window.SoilLogRecord.splitMountainSuffix(getVal('lotAddress'));
                const crops = window.SoilLogRecord.cropsFromImport(getVal('crop'), getVal('area'))
                    .map(c => ({ ...c, unit: 'm2' }));
                const crop = crops.map(c => c.name).join(', ');
                const area = (crops.length > 0 ? window.SoilLogRecord.totalAreaM2(crops) : window.SoilLogRecord.parseImportArea(getVal('area'))).toString();
                const receptionMethod = getVal('receptionMethod') || common.method;
                const note = getVal('note') || '';
                return {
                    id: crypto.randomUUID(), receptionNumber, date, name, phoneNumber, address,
                    subCategory, purpose, receptionMethod, note, groupId: common.groupId,
                    landClass1: LAND_CLASS1_DEFAULT,   // 서식에 경지구분 열이 없다 — numberScopeFilter와 같은 값
                    parcelIndex: 0, totalParcels: 0,
                    parcels: [{ id: crypto.randomUUID(), lotAddress, isMountain, subLots: [],
                        crops,
                        category: subCategory, purpose, note: '' }],
                    lotAddress, area, cropsDisplay: crop || '-',
                    createdAt: common.now, updatedAt: common.now
                };
            },
            skipRowCheck: (record) => {
                if (!record.lotAddress && record.cropsDisplay === '-' && !record.name) return `필지주소, 작물, 성명이 모두 비어 있어 건너뜁니다.`;
                return null;
            },
            postBuildRecords: (records) => {
                const total = records.length;
                records.forEach((l, i) => { l.parcelIndex = i + 1; l.totalParcels = total; });
            },
            // 클라우드 접수번호 확인에 필요하다 (SAMPL-1-170).
            // ⚠️ 토양도 **공통 엑셀 가져오기를 쓴다.** 자체 importer
            //    (soil-result-importer.js, 붙여넣기 경로)와는 별개다 —
            //    "토양은 자체 importer만 쓴다"고 넘겼다가 독립 리뷰가 잡았다.
            manager: this,
            getExistingLogs: () => this.sampleLogs,
            autoNumberFilter: (log) => {
                if (!log.receptionNumber) return false;
                if (log.subCategory === '성토') return false;
                const base = log.receptionNumber.split('-')[0];
                if (base.startsWith('F')) return false;
                return true;
            },
            autoNumberExtract: (log) => {
                const base = log.receptionNumber.split('-')[0];
                return parseInt(base, 10);
            },
            // 가져온 행은 경지구분 열이 없어 전부 농가의뢰다. 번호는 경지구분별 시퀀스라
            // 중복 판정·자동부여도 농가의뢰 범위로 본다 (SAMPL-1-178 독립 검증).
            numberScopeFilter: (log) => (log.landClass1 || LAND_CLASS1_DEFAULT) === LAND_CLASS1_DEFAULT,
            onImportComplete: (records) => {
                records.forEach(logEntry => this.sampleLogs.push(logEntry));
                this.sampleLogs.sort((a, b) => {
                    const partsA = (a.receptionNumber || '').replace(/^F/, '').split('-').map(Number);
                    const partsB = (b.receptionNumber || '').replace(/^F/, '').split('-').map(Number);
                    for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
                        const va = partsA[i] || 0;
                        const vb = partsB[i] || 0;
                        if (va !== vb) return va - vb;
                    }
                    return 0;
                });
                if (!this.saveLogs()) return false;
                this.firebaseBatchSync(); // 대량 import는 전체 동기화
                this.filterAndRenderLogs();
                this.log('엑셀 가져오기 완료:', records.length, '건');
            }
        });
        excelImporter.init();
    }

    // Override: 초기화 후 추가 로직
    // ========================================

    async postInit() {
        // 초기 접수번호 설정
        if (this.receptionNumberInput) {
            this.receptionNumberInput.value = this.generateNextReceptionNumber();
        }

        // 로컬 모드에서만 auto-save 로드 (Firebase 모드에서는 로드 안함)
        if (window.isElectron && this.FileAPI?.autoSavePath && !window.firebaseConfig?.isEnabled()) {
            const autoSaveData = await window.loadFromAutoSaveFile();
            if (autoSaveData && autoSaveData.length > 0 && this.sampleLogs.length === 0) {
                if (!(await this.restoreFromAutoSave(autoSaveData, (d) => this.restoreSavedLogs(d)))) return;
                this.log('로컬 모드: 자동 저장 파일에서 데이터 로드됨:', autoSaveData.length, '건');
                this.filterAndRenderLogs();
                if (this.receptionNumberInput) {
                    this.receptionNumberInput.value = this.generateNextReceptionNumber();
                }
            }
        }

        this.log('토양 시료 접수 페이지 초기화 완료');

        // 기존 addressVerified: false 데이터 처리
        const invalidLogs = this.sampleLogs.filter(l => l.addressVerified === false);
        if (invalidLogs.length > 0) {
            // Electron: IPC로 재검증 가능
            if (window.electronAPI?.vworldGeocode) {
                this.validateAndMarkLogs(invalidLogs).catch(err =>
                    (window.logger?.error || console.error)('기존 필지 재검증 오류:', err)
                );
            } else {
                // 웹: CORS로 VWORLD 접근 불가 → 잘못된 검증 결과 초기화
                let cleared = false;
                invalidLogs.forEach(log => {
                    delete log.addressVerified;
                    cleared = true;
                });
                if (cleared) {
                    try {
                        // 다른 창의 저장분을 덮지 않게 병합해 쓴다. 실패해도 표시만 남는다 — 충돌이면 다시 읽어 다음 저장이 막히지 않게
                        if (!this.writeYearBucket() && this._saveFailure === 'conflict') this.reloadAfterConflict();
                    } catch { /* ignore */ }
                    this.filterAndRenderLogs();
                }
            }
        }
    }

    // ========================================
    // VWORLD 지번 주소 검증
    // ========================================

    async validateParcelAddress(lotAddress) {
        if (!lotAddress || lotAddress === '-') return null;
        if (!navigator.onLine) return null;

        // 시·도 결정 (전국 기관용 — 봉화군/경상북도 가정 제거)
        //  1) 주소에 시·도가 이미 있으면(자동완성 선택 시 JUSO siNm 포함) 약어를 정식명으로 펼쳐 사용
        //     (예: '경북 봉화군…' → '경상북도 봉화군…')
        //  2) 시·도가 없으면 설정의 '기본 시·도'(app_default_sido)로 prefix
        //  3) 설정값도 없으면 시·도 미상 → null 반환(검증 스킵). 강제 prefix로 인한 오검증 방지.
        // 탐지는 constants.js의 완전한 SIDO_PATTERN 재사용(특별자치도 표기 포함). 누락 시 폴백 정규식.
        const SIDO_RE = window.SIDO_PATTERN
            || /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|경기도|강원도|강원특별자치도|충청북도|충청남도|전라북도|전북특별자치도|전라남도|경상북도|경상남도|제주도|제주특별자치도)\s*/;
        // 선두 약어 시·도 → 정식명 매핑은 address-parser.js SSOT(window.expandSido) 재사용
        const SHORT_SIDO_RE = /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(\s)/;
        let fullAddress;
        if (SIDO_RE.test(lotAddress)) {
            fullAddress = lotAddress.replace(SHORT_SIDO_RE, (_, sido, sp) => (window.expandSido ? window.expandSido(sido) : sido) + sp);
        } else {
            let defaultSido = '';
            try { defaultSido = (localStorage.getItem('app_default_sido') || '').trim(); } catch { defaultSido = ''; }
            if (!defaultSido) return null; // 시·도 미상 → 검증 스킵(오검증 방지)
            fullAddress = `${defaultSido} ${lotAddress}`;
        }

        // Electron: main process IPC (apiKey는 main의 process.env에서 직접 사용 → 렌더러 노출 없음)
        if (window.electronAPI?.vworldGeocode) {
            try {
                return await window.electronAPI.vworldGeocode(fullAddress);
            } catch {
                return null;
            }
        }

        // 웹 환경: VWORLD API 키를 렌더러/번들에 노출하지 않기 위해 직접 fetch 경로를 제거함.
        // 좌표 기반 필지 검증은 Electron(IPC, main 프로세스 process.env)에서만 수행하며,
        // 웹 환경에서는 검증을 생략한다(null). 웹에서 검증이 필요하면 서버 프록시를 도입할 것.
        return null;
    }

    async validateAndMarkLogs(logs) {
        const BATCH_SIZE = 5;
        let changed = false;
        const year = String(this.selectedYear); // 검증을 기다리는 사이 연도가 바뀔 수 있다

        for (let i = 0; i < logs.length; i += BATCH_SIZE) {
            const batch = logs.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(
                batch.map(async (log) => {
                    // 필지 주소만 검증 (하위필지는 지번만 저장되므로 제외)
                    const addresses = [];
                    if (log.parcels && log.parcels.length > 0) {
                        log.parcels.forEach(p => {
                            if (p.lotAddress) addresses.push(p.lotAddress);
                        });
                    } else if (log.lotAddress) {
                        addresses.push(log.lotAddress);
                    }
                    if (addresses.length === 0) return null;
                    const verifications = await Promise.allSettled(
                        addresses.map(addr => this.validateParcelAddress(addr))
                    );
                    const values = verifications
                        .filter(r => r.status === 'fulfilled' && r.value !== null)
                        .map(r => r.value);
                    if (values.length === 0) return null;
                    return values.every(v => v === true);
                })
            );
            results.forEach((r, idx) => {
                if (r.status === 'fulfilled' && r.value !== null) {
                    batch[idx].addressVerified = r.value;
                    // 안전망(defense-in-depth): saveLogs는 in-place라 고아 참조가 생기지 않지만,
                    // 전달된 log가 실제 this.sampleLogs 항목과 다른 참조이면 id로 찾아 동기화한다.
                    // (동일 참조면 스킵) — addressVerified가 영속화·풀렌더에 반영되도록 보장.
                    const liveLog = this.findLog(this.rowRef(batch[idx]));
                    if (liveLog && liveLog !== batch[idx]) liveLog.addressVerified = r.value;
                    changed = true;
                }
            });
        }

        // 그 사이 다른 연도를 열었다 — 지금 목록·연도에 쓰면 옛 연도 접수가 섞인다. 다음에 그 연도를 열 때 다시 검증한다
        if (changed && (String(this.selectedYear) !== year || this._bucketBase?.year !== year)) return;
        if (changed) {
            // localStorage + Firebase 개별 저장 (addressVerified 영속화)
            let saved = false;
            try {
                saved = this.writeYearBucket(); // 다른 창의 저장분을 덮지 않게 병합해 쓴다. 실패해도 표시만 남는다
                if (!saved && this._saveFailure === 'conflict') this.reloadAfterConflict();
            } catch { /* 저장 실패 시 무시 */ }
            // 로컬에 못 썼으면(용량·다른 창과 충돌) 클라우드에도 보내지 않는다 — 다른 창의 수정을 클라우드에서 덮는다
            const checked = new Set(logs.map(l => String(l.id)));
            const verifiedLogs = saved ? this.sampleLogs.filter(l => checked.has(String(l.id)) && l.addressVerified !== undefined) : [];
            if (verifiedLogs.length > 0) this.firebaseSaveRecords(verifiedLogs, year);
            // 전체 재렌더링 대신 검증 결과 셀만 DOM에서 직접 업데이트
            logs.forEach(log => {
                const invalidClass = log.addressVerified === false;
                this.tableBody?.querySelectorAll(`tr[data-id="${CSS.escape(this.rowRef(log))}"] td.col-lot-address`).forEach(td => {
                    td.classList.toggle('address-invalid', invalidClass);
                    td.title = invalidClass ? '지번 주소가 VWORLD에서 확인되지 않았습니다' : '';
                });
            });
            const invalidCount = logs.filter(l => l.addressVerified === false).length;
            if (invalidCount > 0) {
                this.showToast(`${invalidCount}건의 필지 주소를 확인하세요 (지번 불일치)`, 'warning');
            }
        }
    }
}

// ========================================
// 인스턴스 생성 및 초기화
// ========================================

document.addEventListener('DOMContentLoaded', async () => {
    const manager = new SoilSampleManager();
    await manager.init();
    await manager.postInit();
    window.soilManager = manager;
});
