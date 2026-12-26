// DOMPurify 를 window 에 올린다. entry 에서 **첫 import** 로 넣어야 한다.
// entry 본문의 `window.DOMPurify = ...` 는 ES import 가 전부 평가된 뒤에 실행되므로,
// 모듈 평가 시점에 sanitizeHTML 을 부르는 스크립트는 DOMPurify 없이 돈다(SAMPL-1-211).
import DOMPurify from 'dompurify';
window.DOMPurify = DOMPurify;
