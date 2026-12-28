// @ts-nocheck
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

// 공용 날짜 입력 (SAMPL-1-194)
await import('../../src/shared/date-field.js')
const DF = window.DateField
const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
const raw = (el) => nativeValue.get.call(el)

/** 사용자가 끝에 한 글자씩 치는 것 */
function typeChars(el, text) {
    for (const ch of text) {
        const next = raw(el) + ch
        nativeValue.set.call(el, next)
        el.setSelectionRange(next.length, next.length)
        el.dispatchEvent(new Event('input', { bubbles: true }))
    }
}
/** 붙여넣기·자동완성처럼 한 번에 바뀌는 것 */
function replaceText(el, text) {
    nativeValue.set.call(el, text)
    el.setSelectionRange(text.length, text.length)
    el.dispatchEvent(new Event('input', { bubbles: true }))
}
function blur(el) { el.dispatchEvent(new Event('change', { bubbles: true })) }

function mount(attrs = '') {
    document.body.innerHTML = `<form id="f"><label for="d">접수일자 <span>*</span></label>
        <input type="date" data-date-field id="d" name="date" ${attrs}></form>`
    DF.upgradeAll(document)
    return document.getElementById('d')
}

beforeEach(() => { window.showToast = vi.fn() })
afterEach(() => { delete HTMLInputElement.prototype.showPicker })

describe('isValidISO', () => {
    it.each([
        ['2026-12-14', true], ['2024-02-29', true], ['2000-02-29', true],
        ['2026-02-29', false], ['1900-02-29', false], ['2026-04-31', false], ['2026-04-30', true],
        ['2026-13-01', false], ['2026-00-10', false], ['2026-01-00', false], ['0000-01-01', false],
        ['2026-1-01', false], ['20261214', false], ['', false], [null, false], ['2026-12-14 ', false]
    ])('%s → %s', (s, ok) => { expect(DF.isValidISO(s)).toBe(ok) })
})

describe('normalizeTyping (마스크)', () => {
    it.each([
        ['2', '2'], ['2026', '2026'], ['20261', '2026-1'], ['202612', '2026-12'], ['2026121', '2026-12-1'],
        ['20261214', '2026-12-14'], ['202612149', '2026-12-14'],
        ['2026-12-14', '2026-12-14'], ['2026.12.14', '2026-12-14'], ['2026/12/14', '2026-12-14'],
        ['2026. 12. 14.', '2026-12-14'], ['2026.1.5', '2026-1-5'], ['2026-1-', '2026-1-'], ['2026-1', '2026-1'],
        ['2026-', '2026-'], ['202612-', '2026-12'], ['abc', ''], ['', ''], ['26-12-14', '26-12-14'],
        ['2026-01-5', '2026-01-5'],
        // 입력 중엔 칸을 다시 해석하지 않는다(F1): 월·연도 교체 중간 상태가 그대로 남는다
        ['2026-1-14', '2026-1-14'], ['2-12-14', '2-12-14'], ['2026--14', '2026--14'], ['-12-14', '-12-14'], ['2-12-14', '2-12-14'],
        // 앞 칸이 다 찼을 때만 넘친 숫자를 다시 채운다(구분자를 지운 경우)
        ['202612-14', '2026-12-14'], ['2026-1214', '2026-12-14'], ['2026-1-145', '2026-1-145'], [' 2026 ', '2026']
    ])('%j → %j', (input, out) => { expect(DF.normalizeTyping(input)).toBe(out) })
})

describe('부착', () => {
    it('type=text·inputmode·placeholder·래퍼·라벨 유지, 달력 미지원이면 버튼 숨김', () => {
        const el = mount('required')
        expect(el.type).toBe('text')
        expect(el.getAttribute('inputmode')).toBe('numeric')
        expect(el.placeholder).toBe('yyyy-mm-dd')
        expect(el.required).toBe(true)
        expect(el.parentElement.className).toBe('date-field')
        expect(el.labels[0].textContent).toContain('접수일자')
        const btn = el.parentElement.querySelector('.date-field-btn')
        expect(btn.hidden).toBe(true)
        expect(btn.getAttribute('aria-label')).toBe('접수일자 달력에서 선택')
        expect(btn.type).toBe('button')
        const picker = el.parentElement.querySelector('.date-field-picker')
        expect(picker.type).toBe('date')
        expect(picker.tabIndex).toBe(-1)
        expect(picker.getAttribute('name')).toBeNull()
    })
    it('두 번 부착해도 한 번만 감싼다', () => {
        const el = mount()
        DF.upgradeAll(document)
        DF.upgrade(el)
        expect(document.querySelectorAll('.date-field').length).toBe(1)
    })
    it('처음 value 속성이 ISO 면 유지', () => {
        document.body.innerHTML = '<input type="date" data-date-field id="d" value="2026-03-04">'
        DF.upgradeAll(document)
        expect(document.getElementById('d').value).toBe('2026-03-04')
    })
    it('나중에 붙는 칸도 MutationObserver 로 바뀐다', async () => {
        document.body.innerHTML = '<div id="host"></div>'
        const host = document.getElementById('host')
        host.innerHTML = '<input type="date" data-date-field id="late">'
        await new Promise(r => setTimeout(r, 0))
        expect(document.getElementById('late').type).toBe('text')
    })
})

describe('입력', () => {
    it('숫자만 쳐도 하이픈이 들어가고 ISO 로 읽힌다', () => {
        const el = mount()
        typeChars(el, '20261214')
        expect(raw(el)).toBe('2026-12-14')
        expect(el.value).toBe('2026-12-14')
        expect(new FormData(document.getElementById('f')).get('date')).toBe('2026-12-14')
    })
    it('하이픈을 직접 쳐도 겹치지 않는다', () => {
        const el = mount()
        typeChars(el, '2026-12-14')
        expect(raw(el)).toBe('2026-12-14')
    })
    it('붙여넣기 2026.1.5 → 2026-01-05', () => {
        const el = mount()
        replaceText(el, '2026.1.5')
        expect(el.value).toBe('')
        blur(el)
        expect(el.value).toBe('2026-01-05')
        expect(window.showToast).not.toHaveBeenCalled()
    })
    it('뒤에서 지우기: 2026-12 에서 한 글자 지우면 2026-1', () => {
        const el = mount()
        typeChars(el, '202612')
        replaceText(el, '2026-1')
        expect(raw(el)).toBe('2026-1')
        replaceText(el, '2026-')
        expect(raw(el)).toBe('2026-')
        expect(el.value).toBe('')
    })
    it('가운데 편집 시 커서가 숫자 기준으로 유지된다', () => {
        const el = mount()
        el.focus()
        typeChars(el, '20261214')
        // 월의 '1' 을 '0' 으로: 2026-02-14 를 만들려고 5번째 자리 뒤에 '0' 을 끼우고 '1' 을 지운 결과
        nativeValue.set.call(el, '2026-0214')
        el.setSelectionRange(6, 6)
        el.dispatchEvent(new Event('input', { bubbles: true }))
        expect(raw(el)).toBe('2026-02-14')
        expect(el.selectionStart).toBe(6)
    })
    it('미완성은 value 가 빈 값, 입력 중엔 빨간 표시 없음', () => {
        const el = mount()
        typeChars(el, '202612')
        expect(el.value).toBe('')
        expect(el.classList.contains('date-field-invalid')).toBe(false)
        expect(el.validity.valid).toBe(false)
    })
})

describe('잘못된 날짜', () => {
    it.each(['20260230', '20261301', '20250229', '20260431'])('%s: change 에서 표시·안내, validity 실패, value 는 빈 값', (s) => {
        const el = mount()
        typeChars(el, s)
        blur(el)
        expect(el.value).toBe('')
        expect(el.validity.customError).toBe(true)
        expect(el.getAttribute('aria-invalid')).toBe('true')
        expect(el.classList.contains('date-field-invalid')).toBe(true)
        expect(window.showToast).toHaveBeenCalledWith(DF.MSG_INVALID, 'error')
        expect(document.getElementById('f').checkValidity()).toBe(false)
    })
    it('윤년 2024-02-29 는 정상', () => {
        const el = mount()
        typeChars(el, '20240229')
        blur(el)
        expect(el.value).toBe('2024-02-29')
        expect(el.validity.valid).toBe(true)
        expect(window.showToast).not.toHaveBeenCalled()
    })
    it('고치면 표시가 풀린다', () => {
        const el = mount()
        typeChars(el, '20260230')
        blur(el)
        replaceText(el, '2026-02-28')
        expect(el.validity.valid).toBe(true)
        expect(el.hasAttribute('aria-invalid')).toBe(false)
    })
    it('reportInvalid: 첫 잘못된 칸에 포커스·안내 후 false, 정상이면 true', () => {
        const el = mount()
        expect(DF.reportInvalid(document.getElementById('f'))).toBe(true)
        typeChars(el, '2026-1')
        expect(DF.reportInvalid(document.getElementById('f'))).toBe(false)
        expect(document.activeElement).toBe(el)
        expect(window.showToast).toHaveBeenCalledWith(DF.MSG_INVALID, 'error')
    })
    it('reportInvalid: 빈 칸은 막지 않는다(필수 여부는 기존 검증 몫)', () => {
        mount('required')
        expect(DF.reportInvalid(document.getElementById('f'))).toBe(true)
        expect(DF.reportInvalid(null)).toBe(true)
    })
    it('required 빈 칸은 native valueMissing', () => {
        const el = mount('required')
        expect(el.validity.valueMissing).toBe(true)
    })
})

describe('min/max', () => {
    it('범위 밖은 customError, 안은 정상', () => {
        const el = mount('min="2026-01-01" max="2026-12-31"')
        el.value = '2025-12-31'
        expect(el.validity.customError).toBe(true)
        expect(el.validationMessage).toContain('2026-01-01 이후')
        el.value = '2027-01-01'
        expect(el.validationMessage).toContain('2026-12-31 이전')
        el.value = '2026-06-01'
        expect(el.validity.valid).toBe(true)
        // native date 처럼 범위 밖이어도 value 는 읽힌다
        el.value = '2027-01-01'
        expect(el.value).toBe('2027-01-01')
    })
})

describe('.value 계약 (native date 와 같게)', () => {
    it('ISO 왕복·빈 값·null', () => {
        const el = mount()
        el.value = '2026-12-14'
        expect(el.value).toBe('2026-12-14')
        expect(raw(el)).toBe('2026-12-14')
        el.value = ''
        expect(el.value).toBe('')
        el.value = null
        expect(el.value).toBe('')
    })
    it('없는 날짜·쓰레기 대입은 빈 값', () => {
        const el = mount()
        el.value = '2026-02-30'
        expect(el.value).toBe('')
        el.value = 'hello'
        expect(raw(el)).toBe('')
    })
    it('구분자가 다른 완성 날짜는 ISO 로 받는다(옛 기록 2026.12.14)', () => {
        const el = mount()
        el.value = '2026.12.14'
        expect(el.value).toBe('2026-12-14')
        el.value = '2026-1-5'
        expect(el.value).toBe('2026-01-05')
    })
    it('valueAsDate: UTC 자정 기준(native 동일)·null·잘못된 타입', () => {
        const el = mount()
        el.valueAsDate = new Date(Date.UTC(2026, 11, 14, 23, 0, 0))
        expect(el.value).toBe('2026-12-14')
        expect(el.valueAsDate.getTime()).toBe(Date.UTC(2026, 11, 14))
        expect(el.valueAsNumber).toBe(Date.UTC(2026, 11, 14))
        el.valueAsDate = null
        expect(el.value).toBe('')
        expect(el.valueAsDate).toBeNull()
        expect(Number.isNaN(el.valueAsNumber)).toBe(true)
        expect(() => { el.valueAsDate = '2026-12-14' }).toThrow(TypeError)
        el.valueAsNumber = Date.UTC(2024, 1, 29)
        expect(el.value).toBe('2024-02-29')
    })
    it('form.reset 은 기본값으로 되돌리고 잘못 표시를 푼다', async () => {
        const el = mount()
        typeChars(el, '20261301')
        blur(el)
        document.getElementById('f').reset()
        await new Promise(r => setTimeout(r, 0))
        expect(raw(el)).toBe('')
        expect(el.classList.contains('date-field-invalid')).toBe(false)
    })
})

describe('달력 버튼', () => {
    it('showPicker 지원 시 버튼이 보이고, 고르면 input·change 가 한 번씩 나간다', () => {
        const shown = vi.fn()
        HTMLInputElement.prototype.showPicker = shown
        const el = mount('min="2026-01-01"')
        el.value = '2026-03-04'
        const btn = el.parentElement.querySelector('.date-field-btn')
        const picker = el.parentElement.querySelector('.date-field-picker')
        expect(btn.hidden).toBe(false)
        const events = []
        el.addEventListener('input', () => events.push('input'))
        el.addEventListener('change', () => events.push('change:' + el.value))
        btn.click()
        expect(shown).toHaveBeenCalledTimes(1)
        expect(picker.value).toBe('2026-03-04')
        expect(picker.min).toBe('2026-01-01')
        picker.value = '2026-12-14'
        picker.dispatchEvent(new Event('change'))
        expect(el.value).toBe('2026-12-14')
        expect(events).toEqual(['input', 'change:2026-12-14'])
    })
    it('Alt+↓ 로도 열린다, 비활성 칸은 안 열린다', () => {
        const shown = vi.fn()
        HTMLInputElement.prototype.showPicker = shown
        const el = mount()
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true }))
        expect(shown).toHaveBeenCalledTimes(1)
        el.disabled = true
        el.parentElement.querySelector('.date-field-btn').click()
        expect(shown).toHaveBeenCalledTimes(1)
    })
    it('showPicker 가 던지면 입력칸에 포커스', () => {
        HTMLInputElement.prototype.showPicker = () => { throw new Error('NotAllowedError') }
        const el = mount()
        el.parentElement.querySelector('.date-field-btn').click()
        expect(document.activeElement).toBe(el)
    })
})

// 각 화면의 실제 index.html 을 올려 모든 date 입력이 바뀌는지
const PAGES = {
    pesticide: ['date', 'searchDateFromInput', 'searchDateToInput', 'mailDateInput', 'importDate', 'paTestDate'],
    soil: ['date', 'searchDateFromInput', 'searchDateToInput', 'mailDateInput', 'importDate'],
    water: ['date', 'searchDateFromInput', 'searchDateToInput', 'mailDateInput', 'importDate', 'analysisTestDate'],
    compost: ['date', 'productionDate', 'liquidProductionDate', 'searchDateFromInput', 'searchDateToInput', 'mailDateInput', 'importDate', 'caTestDate'],
    'heavy-metal': ['date', 'samplingDate', 'searchDateFromInput', 'searchDateToInput', 'mailDateInput', 'importDate', 'hmTestDate'],
    'water-analysis': ['bulkTestDate'],
    heuktoram: ['bulkTestDate']
}

describe.each(Object.entries(PAGES))('화면 %s', (page, ids) => {
    const html = readFileSync(resolve(__dirname, `../../src/${page}/index.html`), 'utf8')
    const entry = readFileSync(resolve(__dirname, `../../src/${page}/${page}-entry.js`), 'utf8')
    it('entry 가 date-field 를 페이지 스크립트보다 먼저 import 한다', () => {
        const at = entry.indexOf("import '../shared/date-field.js'")
        expect(at).toBeGreaterThan(-1)
        const script = entry.indexOf(`import './${page}-script.js'`)
        expect(script).toBeGreaterThan(at)
    })
    it('모든 date 입력이 data-date-field 를 달고 바뀌며 .value 가 ISO 로 읽힌다', () => {
        document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '')
        const before = [...document.querySelectorAll('input[type="date"]')].map(e => e.id)
        expect(before.sort()).toEqual([...ids].sort())
        expect(document.querySelectorAll('input[type="date"]:not([data-date-field])').length).toBe(0)
        DF.upgradeAll(document)
        for (const id of ids) {
            const el = document.getElementById(id)
            expect(el.type, id).toBe('text')
            expect(el.closest('.date-field'), id).not.toBeNull()
            el.valueAsDate = new Date(Date.UTC(2026, 11, 14))
            expect(el.value, id).toBe('2026-12-14')
            typeChars(el, '')
            replaceText(el, '20240229')
            expect(el.value, id).toBe('2024-02-29')
        }
        // 접수일자는 form 안에서 name·required 를 유지해 FormData 로 ISO 가 나간다
        const form = document.getElementById('sampleForm')
        if (form) {
            const d = document.getElementById('date')
            expect(d.required).toBe(true)
            expect(new FormData(form).get('date')).toBe('2024-02-29')
        }
        // 남는 native date 는 달력용 숨은 칸뿐
        const pickers = [...document.querySelectorAll('input[type="date"]')]
        expect(pickers.length).toBe(ids.length)
        expect(pickers.every(p => p.dataset.dateFieldPicker === '1' && !p.name && !p.id)).toBe(true)
    })
})

describe('BaseSampleManager.runGuardedSubmit 날짜 가드', () => {
    it('폼 안 날짜칸이 잘못되면 run 을 부르지 않고, 고치면 부른다', async () => {
        await import('../../src/shared/BaseSampleManager.js')
        const m = new window.BaseSampleManager({ moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 't.json' })
        const el = mount()
        m.form = document.getElementById('f')
        const run = vi.fn(async () => 'ok')
        typeChars(el, '20261301')
        await m.runGuardedSubmit(run)
        expect(run).not.toHaveBeenCalled()
        expect(m._submitting).toBeFalsy()
        expect(document.activeElement).toBe(el)
        replaceText(el, '2026-12-01')
        await expect(m.runGuardedSubmit(run)).resolves.toBe('ok')
        expect(run).toHaveBeenCalledTimes(1)
    })
})

// 브라우저가 하는 것처럼 선택 범위를 text 로 바꾸고 InputEvent 를 보낸다 — 최종 문자열을 한 번에 넣지 않는다
function keyEdit(el, start, end, text, inputType = 'insertText') {
    const r = raw(el)
    const next = r.slice(0, start) + text + r.slice(end)
    nativeValue.set.call(el, next)
    el.setSelectionRange(start + text.length, start + text.length)
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data: text || null }))
}
/** 현재 선택 범위에서 한 글자씩 친다 */
function keys(el, text) {
    for (const ch of text) keyEdit(el, el.selectionStart, el.selectionEnd, ch)
}
function select(el, a, b) { el.focus(); el.setSelectionRange(a, b) }

describe('F1 칸 교체 — 키 경로', () => {
    it.each([['11', '2026-11-14'], ['10', '2026-10-14'], ['03', '2026-03-14'], ['12', '2026-12-14'], ['1', '2026-01-14']])(
        '월(5–7) 선택 후 %s → 이탈 → %s', (typed, want) => {
            const el = mount()
            el.value = '2026-12-14'
            select(el, 5, 7)
            keys(el, typed)
            blur(el)
            expect(el.value).toBe(want)
        })
    it('월 선택 후 1 을 친 중간 상태는 2026-1-14 그대로(0 을 채우지 않는다)', () => {
        const el = mount()
        el.value = '2026-12-14'
        select(el, 5, 7)
        keys(el, '1')
        expect(raw(el)).toBe('2026-1-14')
        expect(el.selectionStart).toBe(6)
    })
    it.each([['3', '2026-12-03'], ['30', '2026-12-30'], ['31', '2026-12-31']])('일(8–10) 선택 후 %s → %s', (typed, want) => {
        const el = mount()
        el.value = '2026-12-14'
        select(el, 8, 10)
        keys(el, typed)
        blur(el)
        expect(el.value).toBe(want)
    })
    it('연도(0–4) 선택 후 2025 → 2025-12-14', () => {
        const el = mount()
        el.value = '2026-12-14'
        select(el, 0, 4)
        keys(el, '2025')
        expect(raw(el)).toBe('2025-12-14')
    })
    it('월을 지우고(2026--14) 새로 치면 다른 칸으로 흐르지 않는다', () => {
        const el = mount()
        el.value = '2026-12-14'
        keyEdit(el, 5, 7, '', 'deleteContentBackward')
        expect(raw(el)).toBe('2026--14')
        keys(el, '11')
        expect(raw(el)).toBe('2026-11-14')
    })
    it('연도를 지우고(-12-14) 새로 치면 2025-12-14', () => {
        const el = mount()
        el.value = '2026-12-14'
        keyEdit(el, 0, 4, '', 'deleteContentBackward')
        expect(raw(el)).toBe('-12-14')
        keys(el, '2025')
        expect(raw(el)).toBe('2025-12-14')
    })
    it('전체 선택 후 숫자만 새로 치면 하이픈 자동', () => {
        const el = mount()
        el.value = '2026-12-14'
        select(el, 0, 10)
        keys(el, '20250301')
        expect(el.value).toBe('2025-03-01')
    })
    it('꽉 찬 칸 가운데에 숫자를 끼우면 되돌린다(뒷자리를 밀어내 다른 날짜가 되지 않게)', () => {
        const el = mount()
        el.value = '2026-01-14'
        select(el, 7, 7)
        keys(el, '1')
        expect(raw(el)).toBe('2026-01-14')
        expect(el.selectionStart).toBe(7)
    })
    it('백스페이스 연속 삭제: 끝에서 빈 칸까지', () => {
        const el = mount()
        el.value = '2026-12-14'
        const seen = []
        while (raw(el) !== '') {
            const n = raw(el).length
            keyEdit(el, n - 1, n, '', 'deleteContentBackward')
            seen.push(raw(el))
        }
        expect(seen).toEqual(['2026-12-1', '2026-12-', '2026-12', '2026-1', '2026-', '2026', '202', '20', '2', ''])
    })
    it('구분자를 직접 친 2026-1-5 는 이탈 때만 2026-01-05', () => {
        const el = mount()
        keys(el, '2026-1-5')
        expect(raw(el)).toBe('2026-1-5')
        expect(el.value).toBe('')
        blur(el)
        expect(el.value).toBe('2026-01-05')
    })
})

describe('F1 Delete 커서', () => {
    it('Delete 로 구분자만 지운 경우 커서가 5 로 넘어간다', () => {
        const el = mount()
        el.value = '2026-12-14'
        el.focus()
        const r = raw(el)
        nativeValue.set.call(el, r.slice(0, 4) + r.slice(5))
        el.setSelectionRange(4, 4)
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentForward' }))
        expect(raw(el)).toBe('2026-12-14')
        expect(el.selectionStart).toBe(5)
    })
})

describe('F2 붙여넣기 — 길이 제한 없음', () => {
    it('maxlength 를 두지 않는다', () => {
        const el = mount()
        expect(el.hasAttribute('maxlength')).toBe(false)
    })
    it.each([['2026. 12. 14.', '2026-12-14'], ['2026 . 1 . 5', '2026-01-05'], ['20261214', '2026-12-14']])(
        '빈 칸에 %j 한 번 삽입 → 이탈 → %s', (pasted, want) => {
            const el = mount()
            keyEdit(el, 0, 0, pasted, 'insertFromPaste')
            blur(el)
            expect(el.value).toBe(want)
        })
    it('숫자 8자를 넘기는 붙여넣기는 되돌린다', () => {
        const el = mount()
        el.value = '2026-12-14'
        keyEdit(el, 10, 10, '2026-12-14', 'insertFromPaste')
        expect(raw(el)).toBe('2026-12-14')
    })
})

describe('IME 조합', () => {
    it('조합 중에는 정규화하지 않고 compositionend 에서 한다', () => {
        const el = mount()
        nativeValue.set.call(el, '2024.02.2ㅎ')
        el.setSelectionRange(11, 11)
        el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText' }))
        expect(raw(el)).toBe('2024.02.2ㅎ')
        nativeValue.set.call(el, '2024.02.29')
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
        expect(raw(el)).toBe('2024-02-29')
    })
})

describe('F3 안내 중복', () => {
    it('이탈 change 직후 제출 가드는 같은 안내를 다시 띄우지 않되 막고 포커스한다', () => {
        const el = mount()
        keys(el, '20260230')
        blur(el)
        expect(DF.reportInvalid(document.getElementById('f'))).toBe(false)
        expect(window.showToast).toHaveBeenCalledTimes(1)
        expect(document.activeElement).toBe(el)
    })
    it('글자가 바뀌면 다시 알린다', () => {
        const el = mount()
        keys(el, '20260230')
        blur(el)
        select(el, 8, 10)
        keys(el, '31')
        blur(el)
        expect(window.showToast).toHaveBeenCalledTimes(2)
    })
    it('제출 가드도 한 자리 월·일을 채운 뒤 검사한다', () => {
        const el = mount()
        keys(el, '2026-1-5')
        expect(DF.reportInvalid(document.getElementById('f'))).toBe(true)
        expect(raw(el)).toBe('2026-01-05')
    })
})
