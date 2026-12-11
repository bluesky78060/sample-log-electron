// @ts-check
/**
 * 농가 ID 순수 규칙 — 생성·검증·정규화, 농가 연결 기준, 2027 신규 입력 판정.
 * DOM·저장소·전역 상태에 기대지 않는다. 난수는 주입할 수 있다.
 * 규칙 원문: docs-internal/plans/2026-11-25-farmer-id-report-qr-plan.md §3.1·§3.6
 *
 * @global window.FarmerId
 */
(function () {
    'use strict';

    // Crockford Base32 — 전화로 불러도 헷갈리지 않게 I L O U를 뺀다
    const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const PREFIX = 'FM';
    const BODY_LENGTH = 10;
    const ID_PATTERN = /^FM-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;
    const COMPACT_PATTERN = /^FM[0-9A-HJKMNP-TV-Z]{10}$/;
    const DEFAULT_MAX_ATTEMPTS = 5;

    // Q17 경계. 시간대는 KST 자정으로 확정(소유자, 2026-12-10, 계획서 §3.6.4 (가)).
    // createdAt은 UTC 문자열이라 문자열 연도로 자르면 1월 1일 00~09시 입력분이 2026년이 된다.
    const FARMER_ID_START_ISO = '2027-01-01T00:00:00+09:00';
    const FARMER_ID_START_MS = Date.UTC(2026, 11, 31, 15, 0, 0, 0);

    const PESTICIDE_SAMPLE_TYPE = '잔류농약';

    /** @param {number} n @returns {Uint8Array} */
    function cryptoRandomBytes(n) {
        const c = globalThis.crypto;
        // 비암호 난수 폴백을 두지 않는다 — 예측 가능한 ID를 조용히 만드느니 실패한다
        if (!c || typeof c.getRandomValues !== 'function') {
            throw new Error('FarmerId: crypto.getRandomValues를 쓸 수 없습니다');
        }
        return c.getRandomValues(new Uint8Array(n));
    }

    /**
     * @param {{ randomBytes?: (n: number) => ArrayLike<number> }} [opts]
     * @returns {string} `FM-XXXXX-XXXXX`
     */
    function generateFarmerId(opts) {
        const randomBytes = (opts && opts.randomBytes) || cryptoRandomBytes;
        const bytes = randomBytes(BODY_LENGTH);
        if (!bytes || bytes.length < BODY_LENGTH) {
            throw new Error('FarmerId: 난수 바이트가 부족합니다');
        }
        let body = '';
        for (let i = 0; i < BODY_LENGTH; i++) {
            const b = bytes[i];
            if (!Number.isInteger(b) || b < 0 || b > 255) {
                throw new RangeError(`FarmerId: 난수 바이트가 0~255 정수가 아닙니다 (${i}번째)`);
            }
            // 256은 32의 배수라 하위 5비트만 써도 문자 분포가 치우치지 않는다
            body += ALPHABET[b & 31];
        }
        return `${PREFIX}-${body.slice(0, 5)}-${body.slice(5)}`;
    }

    /**
     * 이미 쓰인 ID와 겹치면 다시 뽑는다.
     * @param {(id: string) => boolean} exists
     * @param {{ randomBytes?: (n: number) => ArrayLike<number>, maxAttempts?: number }} [opts]
     *   maxAttempts: 1 이상의 안전한 정수, 생략하면 5. 그 밖의 값은 RangeError
     * @returns {string}
     */
    function generateUniqueFarmerId(exists, opts) {
        if (typeof exists !== 'function') {
            throw new TypeError('FarmerId: exists 콜백이 필요합니다');
        }
        const given = opts ? opts.maxAttempts : undefined;
        const maxAttempts = given === undefined ? DEFAULT_MAX_ATTEMPTS : given;
        if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
            throw new RangeError(`FarmerId: maxAttempts는 1 이상의 정수여야 합니다 (${maxAttempts})`);
        }
        for (let i = 0; i < maxAttempts; i++) {
            const id = generateFarmerId(opts);
            if (!exists(id)) return id;
        }
        // 50비트에서 연달아 겹치면 난수원이나 콜백이 고장 난 것이다 — 계속 돌지 않는다
        throw new Error(`FarmerId: ${maxAttempts}회 연속 충돌`);
    }

    /** 저장값 검사 — 정규형만 참이다. @param {unknown} value */
    function isValidFarmerId(value) {
        return typeof value === 'string' && ID_PATTERN.test(value);
    }

    /**
     * 사람이 적은 ID를 정규형으로. 형식이 아니면 null.
     * Crockford 규칙대로 I·L은 1, O는 0으로 읽는다.
     * @param {unknown} value
     * @returns {string | null}
     */
    function normalizeFarmerId(value) {
        if (typeof value !== 'string') return null;
        const compact = value
            .normalize('NFKC')
            .replace(/[\s-]/g, '')
            .toUpperCase()
            .replace(/[IL]/g, '1')
            .replace(/O/g, '0');
        if (!COMPACT_PATTERN.test(compact)) return null;
        return `${PREFIX}-${compact.slice(2, 7)}-${compact.slice(7)}`;
    }

    /** @param {unknown} value @returns {string} */
    function normalizeName(value) {
        if (typeof value !== 'string') return '';
        // 괄호 주석(「김철수(아들)」)은 지우지 않는다 — 다른 사람일 수 있다(§3.6.2)
        return value.normalize('NFC').trim().replace(/\s+/g, ' ');
    }

    /**
     * 숫자만 남긴다. 폼은 하이픈을 씌워 저장하고(utils.js formatPhoneNumber)
     * 토양 가져오기는 trim만 해서(soil-result-importer.js) 두 표기가 섞여 있다.
     * @param {unknown} value
     * @returns {string}
     */
    function normalizePhone(value) {
        if (typeof value !== 'string' && typeof value !== 'number') return '';
        const raw = String(value).normalize('NFKC').trim();
        const digits = raw.replace(/\D/g, '');
        let rest = null;
        if (/^\+\s*82/.test(raw)) rest = digits.slice(2);
        else if (digits.startsWith('0082')) rest = digits.slice(4);
        // 맨 「82…」는 국가번호로 보지 않는다 — 지역번호 없는 국내 번호와 구별할 수 없다
        if (rest === null) return digits;
        if (rest === '') return '';
        return rest.startsWith('0') ? rest : `0${rest}`;
    }

    /**
     * 신청인 조회 키. 이름·전화 중 하나라도 비면 null — 키 없이 묶지 않는다.
     * @param {unknown} name
     * @param {unknown} phone
     * @returns {string | null}
     */
    function applicantKey(name, phone) {
        const n = normalizeName(name);
        const p = normalizePhone(phone);
        if (!n || !p) return null;
        return `${n}|${p}`;
    }

    /**
     * @typedef {Object} FarmerLink
     * @property {'applicant' | 'producer'} basis
     * @property {string | null} key
     * @property {boolean} autoReuse 연결 기준상 자동 재사용 후보가 될 수 있는가. 최종 허가가 아니다 —
     *   후보 농가와의 비교(applicantType 등, 계획서 §3.6.3)는 농가 마스터 쪽이 한다
     */

    /**
     * 레코드를 어느 사람 기준으로 농가에 잇는가(Q7, 계획서 §3.6.2).
     * @param {{ name?: unknown, phoneNumber?: unknown, producerName?: unknown }} record
     * @param {string} sampleType 각 스크립트의 SAMPLE_TYPE
     * @returns {FarmerLink}
     */
    function resolveFarmerLink(record, sampleType) {
        const r = record || {};
        const appKey = applicantKey(r.name, r.phoneNumber);
        const applicant = /** @type {FarmerLink} */ ({
            basis: 'applicant', key: appKey, autoReuse: appKey !== null
        });
        if (sampleType !== PESTICIDE_SAMPLE_TYPE) return applicant;

        const producer = normalizeName(r.producerName);
        if (!producer || producer === normalizeName(r.name)) return applicant;
        // 생산자는 전화번호 입력란이 없어 이름만으로는 동명이인을 가를 수 없다
        return { basis: 'producer', key: producer, autoReuse: false };
    }

    const MAX_EPOCH_MS = 8.64e15;
    const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

    /** @param {string} s @returns {number} 실패 시 NaN */
    function parseIsoWithOffset(s) {
        const m = ISO_PATTERN.exec(s);
        if (!m) return NaN;
        const [y, mo, d, h, mi] = [1, 2, 3, 4, 5].map((i) => Number(m[i]));
        const sec = m[6] ? Number(m[6]) : 0;
        const ms = m[7] ? Number(m[7].padEnd(3, '0')) : 0;
        if (mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return NaN;
        // Date.UTC는 0~99년을 1900년대로 읽으므로 연도는 setUTCFullYear로 넣는다.
        // Date.parse는 2월 30일을 3월 2일로 넘겨 받아 준다 — 달력에 없는 날은 거른다
        const t = new Date(Date.UTC(2000, 0, 1, h, mi, sec, ms));
        t.setUTCFullYear(y, mo - 1, d);
        if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return NaN;
        let offsetMin = 0;
        if (m[8] !== 'Z') {
            const sign = m[8][0] === '-' ? -1 : 1;
            const oh = Number(m[8].slice(1, 3));
            const om = Number(m[8].slice(4, 6));
            if (oh > 23 || om > 59) return NaN;
            offsetMin = sign * (oh * 60 + om);
        }
        return t.getTime() - offsetMin * 60000;
    }

    /**
     * Q17 — 입력(저장) 시각이 경계 이후면 'new'.
     * 오프셋 없는 ISO와 날짜만 있는 값은 'invalid' — 기기 시간대에 따라 답이 달라지고,
     * 날짜만 있는 값은 판정 기준이 아닌 접수일자(`date`)를 잘못 넘긴 것일 가능성이 크다.
     * @param {unknown} createdAt epoch ms(Date가 표현하는 ±8.64e15 안) 또는 오프셋(Z/±hh:mm)이 있는 ISO 문자열
     * @returns {'new' | 'before' | 'invalid'}
     */
    function classifyEntryEra(createdAt) {
        const ms = entryTimeMs(typeof createdAt === 'string' ? createdAt.trim() : createdAt);
        if (Number.isNaN(ms)) return 'invalid';
        return ms >= FARMER_ID_START_MS ? 'new' : 'before';
    }

    /**
     * classifyEntryEra와 같은 규칙으로 시각을 읽는다(앞뒤 공백은 받지 않는다).
     * @param {unknown} value epoch ms 또는 오프셋(Z/±hh:mm)이 있는 ISO 문자열
     * @returns {number} 해석할 수 없거나 Date 범위 밖이면 NaN
     */
    function entryTimeMs(value) {
        let ms = NaN;
        if (typeof value === 'number') ms = value;
        else if (typeof value === 'string') ms = parseIsoWithOffset(value);
        return Number.isFinite(ms) && Math.abs(ms) <= MAX_EPOCH_MS ? ms : NaN;
    }

    window.FarmerId = {
        ALPHABET,
        FARMER_ID_START_ISO,
        FARMER_ID_START_MS,
        PESTICIDE_SAMPLE_TYPE,
        generateFarmerId,
        generateUniqueFarmerId,
        isValidFarmerId,
        normalizeFarmerId,
        normalizeName,
        normalizePhone,
        applicantKey,
        resolveFarmerLink,
        classifyEntryEra,
        entryTimeMs
    };
})();
