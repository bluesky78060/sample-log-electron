import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// 후보 선택 화면 (SAMPL-1-193 §2). 모든 이름·전화·주소는 합성값이다.
await import('../../src/shared/farmer-candidate-picker.js')
const P = window.FarmerCandidatePicker

const ID_A = 'FM-AAAAA-AAAAA'
const ID_B = 'FM-BBBBB-BBBBB'
const farmer = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01012345678',
    applicantType: '개인', address: '경북 봉화군 봉화읍 내성리 1', aliases: [], mergedInto: null,
    createdAt: '2027-01-02T00:00:00.000Z', ...over })

beforeEach(() => {
    document.body.innerHTML = '<button id="submit">저장</button>'
    vi.useFakeTimers({ toFake: ['Date', 'performance'] })
    vi.setSystemTime(Date.UTC(2027, 0, 5, 1, 0, 0))
})
afterEach(() => { vi.useRealTimers() })
/** 바깥 클릭 무시 창이 지난 뒤 */
const afterGrace = () => vi.advanceTimersByTime(P.OUTSIDE_CLICK_GRACE_MS)

describe('마스킹', () => {
    it('전화: 빈 값·1~3자리·4자리 이상', () => {
        expect(P.maskPhone('')).toBe('(전화번호 없음)')
        expect(P.maskPhone(null)).toBe('(전화번호 없음)')
        expect(P.maskPhone('12')).toBe('***')
        expect(P.maskPhone('01012345678')).toBe('***-****-5678')
        expect(P.maskPhone('1234')).toBe('***-****-1234')
    })
    it('이름: 첫 글자 + 나머지 *', () => {
        expect(P.maskName('박대리')).toBe('박**')
        expect(P.maskName('김')).toBe('김')
        expect(P.maskName('')).toBe('')
    })
})

describe('regionOf (§2.3)', () => {
    const table = [
        ['경상북도 봉화군 봉화읍 내성리 123-4', '경상북도 봉화군 봉화읍 내성리'],
        ['경북 봉화군 봉화읍 123-4', '경북 봉화군 봉화읍'],
        ['경북 봉화군 봉화읍 봉화로 123 401호', '경북 봉화군 봉화읍'],
        ['경북 봉화군 봉화로 123', '경북 봉화군'],
        ['서울특별시 종로구 종로1가 1', '서울특별시 종로구'],
        ['세종특별자치시 조치원읍 신흥리 10', '세종특별자치시 조치원읍 신흥리'],
        ['충청북도 청주시 흥덕구 복대동 12', '충청북도 청주시 흥덕구 복대동'],
        ['(36210) 경북 봉화군 봉화읍, 내성리', '경북 봉화군 봉화읍 내성리'],
        ['봉화군', '봉화군'],
        ['경북', '지역 정보 없음'],
        ['', '지역 정보 없음'],
        ['abc 123', '지역 정보 없음'],
        [undefined, '지역 정보 없음']
    ]
    it.each(table)('%s → %s', (input, out) => expect(P.regionOf(input)).toBe(out))

    it('무작위 지번·건물번호·호수·도로명을 붙여도 숫자·로/길 토막이 나오지 않는다', () => {
        const bases = ['경북 봉화군 봉화읍 내성리', '경상북도 봉화군 물야면', '서울 종로구', '세종 조치원읍',
            '충북 청주시 흥덕구 복대동']
        const tails = ['', ' 산', ' 봉화로', ' 새길', ' 중앙1로', ' 2가', ' 101동']
        let seed = 7
        const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
        for (let i = 0; i < 300; i++) {
            const addr = `${bases[rnd(bases.length)]}${tails[rnd(tails.length)]} ${rnd(999)}-${rnd(99)} ${rnd(20)}층 ${rnd(999)}호`
            const r = P.regionOf(addr)
            expect(r).not.toMatch(/\d/)
            for (const tok of r.split(' ')) expect(tok).not.toMatch(/(로|길)$/)
        }
    })
})

describe('buildCandidateViews', () => {
    const rec = (type, log) => ({ type, log })
    it('같은 basis가 아닌 ID·마스터에 없는 ID는 뺀다', () => {
        const master = [farmer(ID_A), farmer(ID_B, { basis: 'producer', phoneDigits: '' })]
        const v = P.buildCandidateViews([ID_A, ID_B, 'FM-CCCCC-CCCCC'], master, [], 'applicant')
        expect(v.map((x) => x.id)).toEqual([ID_A])
        expect(v[0]).toMatchObject({ name: '김철수', phoneMasked: '***-****-5678', area: '경북 봉화군 봉화읍 내성리',
            lastDate: '', counts: '' })
    })
    it('최근 레코드 주소·접수일·타입별 건수(farmerId 없는 레코드 제외)', () => {
        const recs = [
            rec('soil', { farmerId: ID_A, date: '2027-01-03', address: '경북 봉화군 명호면 도천리 9' }),
            rec('soil', { farmerId: ID_A, date: '2027-01-09', address: '경북 봉화군 물야면 오록리 1' }),
            rec('water', { farmerId: ID_A, date: '2027-01-05', address: '경북 봉화군 봉화읍 3' })
        ]
        const [v] = P.buildCandidateViews([ID_A], [farmer(ID_A)], recs, 'applicant')
        expect(v.area).toBe('경북 봉화군 물야면 오록리')
        expect(v.lastDate).toBe('2027-01-09')
        expect(v.counts).toBe('접수 3건 · 토양 2, 수질 1')
    })
    it('생산자 기준: 함께 접수한 신청인은 다를 때만 마스킹해서 보인다', () => {
        const prod = farmer(ID_A, { basis: 'producer', name: '박생산', phoneDigits: '', applicantType: null })
        const [v] = P.buildCandidateViews([ID_A], [prod],
            [rec('pesticide', { farmerId: ID_A, date: '2027-01-02', name: '이대리', producerAddress: '경북 봉화군 춘양면 1' })],
            'producer')
        expect(v).toMatchObject({ coApplicant: '이**', area: '경북 봉화군 춘양면', phoneMasked: '' })
    })
    it('readRecords는 2026 이후 버킷에서 farmerId 있는 것만', () => {
        localStorage.clear()
        localStorage.setItem('soilSampleLogs_2025', JSON.stringify([{ farmerId: ID_A }]))
        localStorage.setItem('soilSampleLogs_2027', JSON.stringify([{ farmerId: ID_A }, { id: 'x' }]))
        localStorage.setItem('heavyMetalSampleLogs_2026', JSON.stringify([{ farmerId: ID_B }]))
        localStorage.setItem('farmers', '[]')
        const storage = { ...localStorage, length: 4, key: (i) => ['soilSampleLogs_2025', 'soilSampleLogs_2027',
            'heavyMetalSampleLogs_2026', 'farmers'][i], getItem: (k) => localStorage.getItem(k) }
        expect(P.readRecords(storage).map((r) => `${r.type}:${r.log.farmerId}`)).toEqual([`soil:${ID_A}`, `heavyMetal:${ID_B}`])
    })
})

/** pick을 열고 DOM을 돌려준다 */
function openPicker(master, { reason = 'name-only', ids = [ID_A], readRecords = () => [], action, autoId, typeRelations } = {}) {
    const p = P.pick({ current: { reason, candidateIds: ids, basis: 'applicant', action, autoId, typeRelations } },
        { basis: 'applicant', readMaster: () => master, readRecords, returnFocus: document.getElementById('submit') })
    const root = document.querySelector('[role="dialog"]')
    return { p, root }
}
const key = (el, k, extra = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }))

describe('화면', () => {
    it('화면 후보 0건이면 모달 없이 auto 미확인(직원 결정 없음)', async () => {
        const { p, root } = openPicker([])
        expect(root).toBeNull()
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })

    it('접근성 속성, 「새 농가」 기본 선택·포커스', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        expect(root.getAttribute('aria-modal')).toBe('true')
        expect(document.getElementById(root.getAttribute('aria-labelledby'))).not.toBeNull()
        expect(root.querySelector('[role="radiogroup"]')).not.toBeNull()
        const radios = root.querySelectorAll('input[type="radio"]')
        expect(radios[0].value).toBe('new')
        expect(radios[0].checked).toBe(true)
        expect(document.activeElement).toBe(radios[0])
        key(root, 'Escape')
        await p
    })

    it('Enter = 저장(확인), DOM 제거, 포커스는 제출 버튼으로', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        key(root.querySelector('input'), 'Enter')
        await expect(p).resolves.toEqual({ choice: 'new', confirmed: true })
        expect(document.querySelector('[role="dialog"]')).toBeNull()
        expect(document.activeElement).toBe(document.getElementById('submit'))
    })

    it('후보 선택 후 저장 → 그 ID 확인, 버튼 문구가 바뀐다', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        const r = root.querySelectorAll('input[type="radio"]')[1]
        r.checked = true
        r.dispatchEvent(new Event('change', { bubbles: true }))
        const ok = root.querySelector('.btn-confirm')
        expect(ok.textContent).toBe('선택한 농가에 묶어서 저장')
        ok.click()
        await expect(p).resolves.toEqual({ choice: ID_A, confirmed: true })
    })

    it('Esc·바깥 = auto 미확인, 돌아가기 = cancelled', async () => {
        let o = openPicker([farmer(ID_A)])
        key(o.root, 'Escape')
        await expect(o.p).resolves.toEqual({ choice: 'auto', confirmed: false })
        o = openPicker([farmer(ID_A)])
        afterGrace()
        o.root.querySelector('.modal-overlay').click()
        await expect(o.p).resolves.toEqual({ choice: 'auto', confirmed: false })
        o = openPicker([farmer(ID_A)])
        o.root.querySelector('.btn-cancel').click()
        await expect(o.p).resolves.toEqual({ cancelled: true })
    })

    it('Tab은 화면 안에서 돈다(Shift+Tab 포함)', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        const back = root.querySelector('.btn-cancel')
        const ok = root.querySelector('.btn-confirm')
        key(document.activeElement, 'Tab')
        expect(document.activeElement).toBe(back)
        key(document.activeElement, 'Tab')
        expect(document.activeElement).toBe(ok)
        key(document.activeElement, 'Tab')
        expect(document.activeElement.value).toBe('new')
        key(document.activeElement, 'Tab', { shiftKey: true })
        expect(document.activeElement).toBe(ok)
        key(root, 'Escape')
        await p
    })

    it('한 번만 resolve — 연속 Enter·클릭', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        const results = []
        p.then((v) => results.push(v))
        key(root, 'Enter')
        key(root, 'Escape')
        root.querySelector('.btn-cancel').click()
        await p
        await Promise.resolve()
        expect(results).toEqual([{ choice: 'new', confirmed: true }])
    })

    it('HTML 조각은 글자 그대로 — 태그를 만들지 않고 엔티티가 이중으로 보이지 않는다', async () => {
        const evil = '<img src=x onerror="window.__x=1">"><script>window.__x=2</script>&amp;'
        const { p, root } = openPicker([farmer(ID_A, { name: evil, address: evil })])
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('script')).toBeNull()
        expect(root.textContent).toContain(evil)
        expect(window.__x).toBeUndefined()
        key(root, 'Escape')
        await p
    })

    it('번호는 뒤 4자리만, 별칭 번호는 보이지 않는다', async () => {
        const { p, root } = openPicker([farmer(ID_A, { aliases: [{ name: '김철수', phoneDigits: '01099998888', until: null }] })])
        expect(root.textContent).toContain('***-****-5678')
        expect(root.textContent).not.toContain('01012345678')
        expect(root.textContent).not.toContain('8888')
        key(root, 'Escape')
        await p
    })

    it('정리 중 예외가 나도 resolve된다', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        root.remove = () => { throw new Error('boom') }
        key(root, 'Escape')
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })

    it('내부 예외(마스터 읽기 실패) → auto 미확인 + failed, reject하지 않는다', async () => {
        const p = P.pick({ current: { reason: 'name-only', candidateIds: [ID_A], basis: 'applicant' } },
            { basis: 'applicant', readMaster: () => { throw new Error('x') }, readRecords: () => [] })
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false, failed: true })
    })

    it('렌더 예외 → failed', async () => {
        const doc = { createElement: () => { throw new Error('render') }, body: document.body }
        const p = P.pick({ current: { reason: 'name-only', candidateIds: [ID_A], basis: 'applicant' } },
            { basis: 'applicant', readMaster: () => [farmer(ID_A)], readRecords: () => [], document: doc })
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false, failed: true })
    })
})

describe('M1b — 자동 재사용 화면((b) 구분 모름·(c) 정확 일치 여럿)', () => {
    const multi = (over = {}) => openPicker([farmer(ID_B), farmer(ID_A)], { reason: 'exact-multiple', ids: [ID_B, ID_A],
        action: 'reuse', autoId: ID_A, typeRelations: { [ID_A]: 'same', [ID_B]: 'same' }, ...over })
    const checked = (root) => root.querySelector('input[type="radio"]:checked')

    it('자동 농가가 처음 선택·포커스, 목록 맨 위, 태그는 그 항목에만, 버튼은 「묶어서 저장」', async () => {
        const { p, root } = multi()
        const radios = [...root.querySelectorAll('input[type="radio"]')]
        expect(radios.map((r) => r.value)).toEqual([ID_A, ID_B, 'new'])
        expect(checked(root).value).toBe(ID_A)
        expect(document.activeElement).toBe(radios[0])
        const labels = radios.map((r) => r.closest('label').textContent)
        expect(labels.filter((t) => t.includes('자동 연결 · 가장 먼저 등록'))).toHaveLength(1)
        expect(labels[0]).toContain('자동 연결 · 가장 먼저 등록 (기본)')
        expect(labels.filter((t) => t.includes('(기본)'))).toHaveLength(1)
        expect(root.querySelector('.btn-confirm').textContent).toBe('선택한 농가에 묶어서 저장')
        expect(root.textContent).toContain('가장 먼저 등록된 농가에 자동으로 연결했습니다')
        key(root, 'Escape')
        await p
    })

    it('Enter = 자동 농가 확인', async () => {
        const { p, root } = multi()
        key(checked(root), 'Enter')
        await expect(p).resolves.toEqual({ choice: ID_A, confirmed: true })
    })

    it('Esc·바깥 = auto 미확인(새 농가가 아니다)', async () => {
        let o = multi()
        key(o.root, 'Escape')
        await expect(o.p).resolves.toEqual({ choice: 'auto', confirmed: false })
        o = multi()
        afterGrace()
        o.root.querySelector('.modal-overlay').click()
        await expect(o.p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })

    it('다른 후보·「새 농가」 선택', async () => {
        let o = multi()
        let r = o.root.querySelector(`input[value="${ID_B}"]`)
        r.checked = true
        r.dispatchEvent(new Event('change', { bubbles: true }))
        o.root.querySelector('.btn-confirm').click()
        await expect(o.p).resolves.toEqual({ choice: ID_B, confirmed: true })
        o = multi()
        r = o.root.querySelector('input[value="new"]')
        r.checked = true
        r.dispatchEvent(new Event('change', { bubbles: true }))
        expect(o.root.querySelector('.btn-confirm').textContent).toBe('새 농가로 저장')
        o.root.querySelector('.btn-confirm').click()
        await expect(o.p).resolves.toEqual({ choice: 'new', confirmed: true })
    })

    it('구분 모름: 구분 관계 표시(자동 = 구분 모름, 더 이른 다른 구분 = 구분 다름), 안내 문구', async () => {
        const { p, root } = openPicker([farmer(ID_B, { applicantType: '법인' }), farmer(ID_A, { applicantType: null })],
            { reason: 'applicant-type-unknown', ids: [ID_B, ID_A], action: 'reuse', autoId: ID_A,
                typeRelations: { [ID_B]: 'different', [ID_A]: 'unknown' } })
        const labels = [...root.querySelectorAll('label')].map((l) => l.textContent)
        expect(labels[0]).toContain('자동 연결')
        expect(labels[0]).toContain('구분 모름')
        expect(labels[1]).toContain('구분 다름')
        expect(root.textContent).toContain('개인/법인 구분을 확인하지 못해 자동으로 연결했습니다')
        key(root, 'Escape')
        await p
    })

    it('(c) 화면 후보가 1건으로 줄면 모달 없이 auto / (b)는 1건이면 띄운다', async () => {
        const c = multi({})
        key(c.root, 'Escape'); await c.p
        document.body.innerHTML = '<button id="submit">저장</button>'
        const o = openPicker([farmer(ID_A)], { reason: 'exact-multiple', ids: [ID_B, ID_A], action: 'reuse', autoId: ID_A })
        expect(o.root).toBeNull()
        await expect(o.p).resolves.toEqual({ choice: 'auto', confirmed: false })
        const b = openPicker([farmer(ID_A, { applicantType: null })], { reason: 'applicant-type-unknown', ids: [ID_A],
            action: 'reuse', autoId: ID_A })
        expect(b.root).not.toBeNull()
        key(b.root, 'Escape'); await b.p
    })

    it('자동 농가가 화면에 없으면 모달 없이 auto(기본을 새 농가로 띄우지 않는다)', async () => {
        const o = openPicker([farmer(ID_B), farmer('FM-CCCCC-CCCCC')], { reason: 'exact-multiple',
            ids: [ID_A, ID_B, 'FM-CCCCC-CCCCC'], action: 'reuse', autoId: ID_A })
        expect(o.root).toBeNull()
        await expect(o.p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })

    it('(a) 화면은 그대로 새 농가가 처음 선택(회귀)', async () => {
        const { p, root } = openPicker([farmer(ID_A)], { action: 'new', autoId: null })
        expect(checked(root).value).toBe('new')
        expect(root.textContent).not.toContain('자동 연결')
        key(root, 'Escape')
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })
})

describe('바깥 클릭 무시 창 — 제출 더블클릭의 둘째 클릭', () => {
    it('400~500ms 사이의 상수', () => {
        expect(P.OUTSIDE_CLICK_GRACE_MS).toBeGreaterThanOrEqual(400)
        expect(P.OUTSIDE_CLICK_GRACE_MS).toBeLessThanOrEqual(500)
    })
    it('열린 직후 바깥 클릭은 무시 — 모달이 남는다. 창이 지나면 Esc와 같다', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        root.querySelector('.modal-overlay').click()
        vi.advanceTimersByTime(P.OUTSIDE_CLICK_GRACE_MS - 1)
        root.querySelector('.modal-overlay').click()
        expect(document.querySelector('[role="dialog"]')).not.toBeNull()
        vi.advanceTimersByTime(1)
        root.querySelector('.modal-overlay').click()
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false })
        expect(document.querySelector('[role="dialog"]')).toBeNull()
    })
    it.each([
        ['Esc', (root) => key(root, 'Escape'), { choice: 'auto', confirmed: false }],
        ['돌아가기', (root) => root.querySelector('.btn-cancel').click(), { cancelled: true }],
        ['확인 버튼', (root) => root.querySelector('.btn-confirm').click(), { choice: 'new', confirmed: true }],
        ['Enter', (root) => key(root.querySelector('input'), 'Enter'), { choice: 'new', confirmed: true }]
    ])('%s는 열린 직후에도 즉시 동작', async (_, act, want) => {
        const { p, root } = openPicker([farmer(ID_A)])
        act(root)
        await expect(p).resolves.toEqual(want)
    })
    it('자동 재사용 화면에서도 열린 직후 바깥 클릭은 무시', async () => {
        const { p, root } = openPicker([farmer(ID_A, { applicantType: null })], { reason: 'applicant-type-unknown',
            ids: [ID_A], action: 'reuse', autoId: ID_A })
        root.querySelector('.modal-overlay').click()
        expect(document.querySelector('[role="dialog"]')).not.toBeNull()
        key(root, 'Escape')
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })
    // 리뷰 재현: 경과는 advanceTimersByTime(단조), 벽시계 보정은 setSystemTime
    it('60ms 경과 + 시스템 시각 +1000ms 보정 → 닫히지 않는다', () => {
        const { root } = openPicker([farmer(ID_A)])
        vi.advanceTimersByTime(60)
        vi.setSystemTime(Date.now() + 1000)
        root.querySelector('.modal-overlay').click()
        expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    })
    it('500ms 경과 + 시스템 시각 -1시간 보정 → 닫힌다', async () => {
        const { p, root } = openPicker([farmer(ID_A)])
        vi.advanceTimersByTime(500)
        vi.setSystemTime(Date.now() - 3600 * 1000)
        root.querySelector('.modal-overlay').click()
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })
})

describe('무시 구간의 바깥 클릭이 포커스를 모달 밖으로 빼지 않는다', () => {
    const mousedown = (el) => {
        const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
        el.dispatchEvent(e)
        return e
    }
    it.each([60, 150, 300])('%ims: mousedown 기본 동작 취소', (ms) => {
        const { root } = openPicker([farmer(ID_A)])
        vi.advanceTimersByTime(ms)
        expect(mousedown(root.querySelector('.modal-overlay')).defaultPrevented).toBe(true)
    })
    it('창이 지나면 mousedown 은 그대로 둔다', () => {
        const { root } = openPicker([farmer(ID_A)])
        afterGrace()
        expect(mousedown(root.querySelector('.modal-overlay')).defaultPrevented).toBe(false)
    })
    it.each([60, 150, 300])('%ims: 포커스가 BODY 로 빠졌어도 무시 클릭 뒤 라디오로 돌아오고 Esc 가 닫는다', async (ms) => {
        const { p, root } = openPicker([farmer(ID_A)])
        vi.advanceTimersByTime(ms)
        document.activeElement.blur()
        expect(document.activeElement).toBe(document.body)
        root.querySelector('.modal-overlay').click()
        expect(root.contains(document.activeElement)).toBe(true)
        expect(document.activeElement.matches('input[type="radio"]:checked')).toBe(true)
        key(document.activeElement, 'Escape')
        await expect(p).resolves.toEqual({ choice: 'auto', confirmed: false })
    })
    it('무시 클릭은 모달 안의 포커스를 옮기지 않는다', () => {
        const { root } = openPicker([farmer(ID_A)])
        const back = root.querySelector('.btn-cancel')
        back.focus()
        root.querySelector('.modal-overlay').click()
        expect(document.activeElement).toBe(back)
    })
})
