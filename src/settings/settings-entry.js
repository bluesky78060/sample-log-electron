// npm packages
// DOMPurify 는 반드시 첫 import — settings-script.js 가 평가 중에 sanitizeHTML 을 부른다 (SAMPL-1-211)
import '../shared/dompurify-global.js';
import * as XLSX from 'xlsx-js-style';
window.XLSX = XLSX; // 작물 데이터 .xlsx 파싱에 필요 (SAMPL-1-126, soil-entry.js와 동일 패턴)

// Shared modules (순서 유지 - window.* 전역 설정)
import '../shared/logger.js';
import '../shared/network-config.js';
import '../shared/network-access.js';
import '../shared/firebase-config.js';
import '../shared/firestore-db.js';
import '../shared/storage-manager.js';
import '../shared/sanitize.js';
import '../shared/toast.js';
import '../shared/theme.js';
import '../shared/cache-manager.js';
// 접수번호 정합성 점검 (SAMPL-1-155) — 순수 함수만 노출한다
import '../shared/reception-audit.js';

// MRL API (식품안전나라)
import '../shared/mrl-api.js';

// 작물 데이터 (SAMPL-1-126): 번들 기본값 + 자체 업로드 로더/파서
import '../cropData.js';
import '../shared/crop-data-loader.js';

// 설정 「하위필지 접수」 키 (SAMPL-1-203) — 토양 화면과 같은 모듈을 쓴다
import '../soil/sublot-setting.js';

// Main script
import './settings-script.js';
