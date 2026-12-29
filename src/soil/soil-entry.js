// npm packages
import * as XLSX from 'xlsx-js-style';
import DOMPurify from 'dompurify';
window.XLSX = XLSX;
window.DOMPurify = DOMPurify;

// Shared modules (순서 유지 - window.* 전역 설정)
import '../shared/sanitize.js';
import '../shared/constants.js';
import '../shared/file-api.js';
import '../shared/utils.js';
import '../shared/toast.js';
// 년-월-일 날짜 입력 (SAMPL-1-194) — 페이지 스크립트보다 먼저 data-date-field 칸을 바꾼다
import '../shared/date-field.js';
import '../shared/pagination.js';
// 목록 고정 열 오프셋을 실제 폭에서 계산한다 (SAMPL-1-171)
import '../shared/sticky-columns.js';
import '../shared/address.js';
import '../shared/address-parser.js';
import '../shared/autocomplete-manager.js';
import '../shared/juso-service.js';
import '../shared/search-filter.js';
import '../shared/form-validator.js';
import '../shared/theme.js';
import '../shared/tooltip.js';
import '../shared/logger.js';
import '../shared/network-config.js';
import '../shared/network-access.js';
import '../shared/firebase-config.js';
import '../shared/firestore-db.js';
import '../shared/storage-manager.js';
import '../shared/sync-utils.js';
// 농가 ID 연결 (SAMPL-1-190) — 순서 고정: farmer-link가 앞 둘을, farmer-form-link가 farmer-link를 쓴다
import '../shared/farmer-id.js';
import '../shared/farmer-registry.js';
import '../shared/farmer-link.js';
import '../shared/farmer-form-link.js';
import '../shared/farmer-candidate-picker.js';
import '../shared/year-bucket-merge.js';
import '../shared/result-store.js';
import '../shared/BaseSampleManager.js';
import '../shared/excel-import-manager.js';

// Data
import '../cropData.js';
// 작물 데이터 자체 업로드 로더 (SAMPL-1-126): cropData.js 뒤에 로드해 window.CROP_DATA 교체 가능
import '../shared/crop-data-loader.js';
window.CropDataLoader?.loadCropDataOnStartup?.(); // fire-and-forget (await 금지)
// 정적 시·군 데이터 제거 - 자동완성은 juso API 단독

// Soil-specific pure logic modules (window.* 전역, soil-script보다 먼저 로드)
import './reception-number.js';
// 레코드 빌더 순수 로직 (soil-script.js 전 — window.SoilLogRecord 준비)
import './soil-log-record.js';
// 완료 그룹핑 순수 로직 (soil-script.js 전 — window.ReceptionGroup 준비)
import './reception-group.js';
// 작물 검색 순수 로직 (SAMPL-1-156 — window.CropSearch 준비)
import './crop-search.js';
// 하위필지 식별 순수 로직 (SAMPL-1-159 — window.SubLotIdentity 준비)
import './sublot-identity.js';
// 한 시료 묶음 순수 로직 (SAMPL-1-200 — window.SampleBundle 준비)
import './sample-bundle.js';
// 설정 「하위필지 접수」 (SAMPL-1-203 — window.SubLotSetting 준비)
import './sublot-setting.js';

// 수정 저장 때 흙토람 검정결과를 작물·지번을 따라 옮긴다 (SAMPL-1-202) — 흙토람과 같은 결과 저장소
import '../shared/analysis-db.js';
import './soil-result-rekey.js';

// Main script
import './soil-script.js';

// 엑셀 가져오기 모달 (SAMPL-1-85: soil-result-importer, 자체완결 · soil-script 이후 로드)
import './soil-result-importer.js';
