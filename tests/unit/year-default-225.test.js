// @ts-nocheck
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// SAMPL-1-225 — 올해가 기본 연도, 접수일자 해가 다르면 확인, 「오늘」은 이 기기 달력(KST 0~9시에 하루 전이 되지 않는다)
// 한국 시간으로 못 박는다: UTC 로 도는 기계에서는 하루 전 오류가 드러나지 않는다
process.env.TZ = 'Asia/Seoul'

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
})

const at = (iso) => vi.setSystemTime(new Date(iso))

function createManager() {
    const m = new window.BaseSampleManager({
        moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'test-autosave.json',
    })
    m.form = document.createElement('form')
    m.dateInput = { value: '' }
    return m
}

beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    window.confirm = vi.fn(() => true)
    window.DateField = undefined
})
afterEach(() => vi.useRealTimers())

describe('올해가 기본 연도 (init)', () => {
    /** init 중 화면·저장소 의존은 막고 연도 결정만 본다 */
    async function openedYear(now, dataYears) {
        at(now)
        for (const y of dataYears) localStorage.setItem(`testSampleLogs_${y}`, JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        const m = createManager()
        for (const fn of ['initFirebase', 'initAutoSave', 'initUI', 'setupEventListeners', 'setupTypeSpecificEvents', 'handleHashChange']) m[fn] = async () => {}
        m.syncYearSelects = (y) => { m.selectedYear = y }
        const loaded = []
        m.loadYearData = async (y) => { loaded.push(y) }
        await m.init()
        return { year: m.selectedYear, loaded }
    }

    it('올해 자료가 없고 작년 자료만 있어도 올해를 연다', async () => {
        const r = await openedYear('2027-01-02T10:00:00+09:00', [2026])
        expect(r.year).toBe('2027')
        expect(r.loaded).toEqual(['2027'])
    })

    it('올해 자료가 있으면 올해를 연다', async () => {
        expect((await openedYear('2027-01-02T10:00:00+09:00', [2026, 2027])).year).toBe('2027')
    })

    it('자료가 하나도 없어도 올해를 연다', async () => {
        expect((await openedYear('2027-01-02T10:00:00+09:00', [])).year).toBe('2027')
    })

    it('findYearWithData 는 더 이상 없다', () => {
        expect(createManager().findYearWithData).toBeUndefined()
    })
})

describe('「오늘」은 이 기기 달력의 날짜', () => {
    it('한국 시간 새해 00:30 은 2027-01-01 이다 (UTC 로 자르면 2026-12-31)', () => {
        expect(window.BaseSampleManager.today(new Date('2027-01-01T00:30:00+09:00'))).toBe('2027-01-01')
    })

    it('한국 시간 08:59 까지도 같은 날이고 09:01 도 같은 날이다', () => {
        expect(window.BaseSampleManager.today(new Date('2027-01-01T08:59:00+09:00'))).toBe('2027-01-01')
        expect(window.BaseSampleManager.today(new Date('2027-01-01T09:01:00+09:00'))).toBe('2027-01-01')
    })

    it('한국 시간 12/31 23:59 는 아직 2026-12-31 이다', () => {
        expect(window.BaseSampleManager.today(new Date('2026-12-31T23:59:00+09:00'))).toBe('2026-12-31')
    })

    it('인자 없이 부르면 지금(시계)을 쓴다', () => {
        at('2027-01-01T00:10:00+09:00')
        expect(window.BaseSampleManager.today()).toBe('2027-01-01')
    })

    it('접수 뒤 폼 초기화의 접수일자도 오늘이다', () => {
        at('2027-01-01T00:30:00+09:00')
        const m = createManager()
        m.selectedYear = '2027'
        m.form = null
        document.body.innerHTML = '<input id="date">'
        m.dateInput = document.getElementById('date')
        m.generateNextReceptionNumber = () => '1'
        m.resetForm()
        expect(document.getElementById('date').value).toBe('2027-01-01')
    })
})

describe('접수일자 해 확인 (confirmReceptionYear)', () => {
    function managerWith({ now, year, date }) {
        at(now)
        const m = createManager()
        m.selectedYear = year
        m.dateInput.value = date
        return m
    }

    it('접수일자가 대장의 해이자 올해이면 묻지 않는다', () => {
        const m = managerWith({ now: '2027-01-02T10:00:00+09:00', year: '2027', date: '2027-01-02' })
        expect(m.confirmReceptionYear()).toBe(true)
        expect(window.confirm).not.toHaveBeenCalled()
    })

    it('올해 자료 없이 작년 대장이 열려 있던 경우 — 접수일자 2027, 대장 2026 → 묻는다', () => {
        const m = managerWith({ now: '2027-01-02T10:00:00+09:00', year: '2026', date: '2027-01-02' })
        window.confirm = vi.fn(() => false)
        expect(m.confirmReceptionYear()).toBe(false)
        expect(window.confirm.mock.calls[0][0]).toMatch(/2027-01-02.*2026년 대장/s)
    })

    it('켜 둔 채 해가 바뀐 경우 — 날짜 12/31·대장 2026, 오늘은 2027 → 묻는다', () => {
        const m = managerWith({ now: '2027-01-01T00:10:00+09:00', year: '2026', date: '2026-12-31' })
        window.confirm = vi.fn(() => false)
        expect(m.confirmReceptionYear()).toBe(false)
        expect(window.confirm.mock.calls[0][0]).toMatch(/올해\(2027년\)가 아닙니다/)
    })

    it('1월에 작년 대장을 열어 작년 날짜로 넣어도 올해가 아니므로 묻는다', () => {
        const m = managerWith({ now: '2027-01-05T10:00:00+09:00', year: '2026', date: '2026-12-30' })
        m.confirmReceptionYear()
        expect(window.confirm).toHaveBeenCalledTimes(1)
    })

    it('대장 2027 에 작년 날짜 → 묻는다', () => {
        const m = managerWith({ now: '2027-01-05T10:00:00+09:00', year: '2027', date: '2026-12-30' })
        m.confirmReceptionYear()
        expect(window.confirm).toHaveBeenCalledTimes(1)
    })

    it('확인하면 저장을 이어간다', () => {
        const m = managerWith({ now: '2027-01-02T10:00:00+09:00', year: '2026', date: '2027-01-02' })
        expect(m.confirmReceptionYear()).toBe(true)
    })

    it('날짜가 비었거나 잘못이면 묻지 않는다(각 화면의 검증이 안내한다)', () => {
        for (const date of ['', '2027-1-2', 'abc']) {
            const m = managerWith({ now: '2027-01-02T10:00:00+09:00', year: '2026', date })
            expect(m.confirmReceptionYear()).toBe(true)
        }
        expect(window.confirm).not.toHaveBeenCalled()
    })

    describe('수정', () => {
        function editing(date) {
            const m = managerWith({ now: '2027-01-05T10:00:00+09:00', year: '2026', date })
            m.sampleLogs = [{ id: 'a', date: '2026-06-01' }]
            m.editingId = 'a'
            m.rememberEditOrigin()
            m.dateInput.value = date
            return m
        }

        it('접수일자를 안 바꾸고 고치면 묻지 않는다(옛 해 접수의 이름·전화 수정)', () => {
            expect(editing('2026-06-01').confirmReceptionYear()).toBe(true)
            expect(window.confirm).not.toHaveBeenCalled()
        })

        it('접수일자를 다른 해로 바꿔 저장하면 묻는다', () => {
            editing('2027-01-03').confirmReceptionYear()
            expect(window.confirm).toHaveBeenCalledTimes(1)
        })

        it('같은 해 안에서 바꿔도 올해가 아니면 묻는다', () => {
            editing('2026-06-02').confirmReceptionYear()
            expect(window.confirm).toHaveBeenCalledTimes(1)
        })

        function groupEditing(dates, entered, planned) {
            const m = managerWith({ now: '2027-01-05T10:00:00+09:00', year: '2026', date: entered })
            m.sampleLogs = dates.map((date, i) => ({ id: `g${i}`, date }))
            m.editingGroupIds = m.sampleLogs.map(l => l.id)
            m.rememberEditOrigin()
            if (planned !== undefined) m.plannedRecordCount = () => planned
            return m
        }

        it('묶음 수정 — 모든 건의 날짜가 입력과 같으면 안 바꾼 것이다', () => {
            expect(groupEditing(['2026-06-01', '2026-06-01'], '2026-06-01', 2).confirmReceptionYear()).toBe(true)
            expect(window.confirm).not.toHaveBeenCalled()
        })

        it('묶음 수정 — 건마다 날짜가 다른데 한 건의 날짜로 맞춰 저장하면 묻는다 (저장은 그룹 전체에 입력 날짜를 쓴다)', () => {
            groupEditing(['2026-06-01', '2026-07-02'], '2026-07-02', 2).confirmReceptionYear()
            expect(window.confirm).toHaveBeenCalledTimes(1)
        })

        it('수정에서 행이 늘어 새 레코드가 생기면 날짜를 안 바꿔도 묻는다', () => {
            groupEditing(['2026-06-01', '2026-06-01'], '2026-06-01', 3).confirmReceptionYear()
            expect(window.confirm).toHaveBeenCalledTimes(1)
        })

        it('수정에서 행이 줄거나 그대로면 묻지 않는다', () => {
            expect(groupEditing(['2026-06-01', '2026-06-01'], '2026-06-01', 1).confirmReceptionYear()).toBe(true)
            expect(window.confirm).not.toHaveBeenCalled()
        })

        it('단건 수정의 기본 레코드 수는 1 이다', () => {
            expect(editing('2026-06-01').plannedRecordCount()).toBe(1)
        })
    })
})

describe('취소하면 저장도 입력 변경도 없다 (runGuardedSubmit)', () => {
    function submit({ answer }) {
        at('2027-01-02T10:00:00+09:00')
        const m = createManager()
        m.selectedYear = '2026'
        m.dateInput.value = '2027-01-02'
        m.setSubmitBusy = vi.fn()
        window.confirm = vi.fn(() => answer)
        const run = vi.fn(async () => 'saved')
        return { m, run }
    }

    it('취소 — run 을 부르지 않고, 제출 중 표시도 남기지 않고, 입력은 그대로다', async () => {
        const { m, run } = submit({ answer: false })
        const r = await m.runGuardedSubmit(run)
        expect(r).toBeUndefined()
        expect(run).not.toHaveBeenCalled()
        expect(m._submitting).toBeFalsy()
        expect(m.setSubmitBusy).not.toHaveBeenCalled()
        expect(m.dateInput.value).toBe('2027-01-02')
        expect(m.selectedYear).toBe('2026')
    })

    it('확인 — run 을 한 번 부른다', async () => {
        const { m, run } = submit({ answer: true })
        expect(await m.runGuardedSubmit(run)).toBe('saved')
        expect(run).toHaveBeenCalledTimes(1)
    })

    it('취소한 뒤 다시 저장해도 막혀 있지 않다', async () => {
        const { m, run } = submit({ answer: false })
        await m.runGuardedSubmit(run)
        window.confirm = vi.fn(() => true)
        expect(await m.runGuardedSubmit(run)).toBe('saved')
    })
})

describe('연도 없는 옛 저장 키 마이그레이션 (migrateYearlessData)', () => {
    const legacy = [
        { id: 'old1', receptionNumber: '1', date: '2019-05-01', name: '옛1' },
        { id: 'old2', receptionNumber: '2', date: '2019-05-02', name: '옛2' },
    ]
    const other = [{ id: 'n1', receptionNumber: '9', date: '2025-12-30', name: '무관' }]
    const MARK = 'testSampleLogs_migrated'
    const put = (k, v) => localStorage.setItem(k, JSON.stringify(v))
    const get = (k) => JSON.parse(localStorage.getItem(k))
    const raw = (k) => localStorage.getItem(k)
    /** 그 날짜에 화면을 연 것처럼 이전을 한 번 돌린다 */
    function open(now, seed = {}) {
        at(now)
        for (const [k, v] of Object.entries(seed)) put(k, v)
        const m = createManager()
        m.selectedYear = String(new Date().getFullYear())
        m.migrateYearlessData()
        return m
    }
    const open2026 = (seed) => open('2026-12-30T10:00:00+09:00', seed)
    const open2027 = (seed) => open('2027-01-02T10:00:00+09:00', seed)
    afterEach(() => vi.restoreAllMocks())

    it('연도별 저장소가 하나도 없으면 옛 자료를 선택 연도로 옮기고 표식을 남긴다(옛 키는 남긴다)', () => {
        open2027({ testSampleLogs: legacy })
        expect(get('testSampleLogs_2027')).toEqual(legacy)
        expect(get('testSampleLogs')).toEqual(legacy)
        expect(raw(MARK)).toBeTruthy()
    })

    it('재현 A — 옮긴 접수의 이름을 고쳐 새 ID 가 붙었어도 새해에 수정 전 원본이 다시 들어오지 않는다', () => {
        const noId = [{ receptionNumber: '1', date: '2019-05-01', name: '옛1' }]
        open2027({ testSampleLogs: noId, testSampleLogs_2026: [{ id: 'new-uuid', receptionNumber: '1', date: '2019-05-01', name: '고친이름' }] })
        expect(raw('testSampleLogs_2027')).toBeNull()
        expect(raw(MARK)).toBeTruthy()
    })

    it('재현 B — 옮긴 대장을 모두 비웠고 다른 해에 무관한 접수만 남았어도 새해에 지운 접수가 되살아나지 않는다', () => {
        open2027({ testSampleLogs: legacy, testSampleLogs_2026: [], testSampleLogs_2025: other })
        expect(raw('testSampleLogs_2027')).toBeNull()
        expect(get('testSampleLogs_2025')).toEqual(other)
        expect(raw(MARK)).toBeTruthy()
    })

    it('한 번 옮긴 뒤에는 대장을 전부 비워도, 해가 바뀌어도 다시 옮기지 않는다', () => {
        open2026({ testSampleLogs: legacy })
        expect(get('testSampleLogs_2026')).toEqual(legacy)
        put('testSampleLogs_2026', [])
        open2027()
        expect(raw('testSampleLogs_2027')).toBeNull()
        expect(get('testSampleLogs_2026')).toEqual([])
    })

    it('표식이 있으면 연도 대장이 하나도 없어도 옮기지 않는다', () => {
        localStorage.setItem(MARK, '1')
        open2027({ testSampleLogs: legacy })
        expect(raw('testSampleLogs_2027')).toBeNull()
    })

    it('표식은 시료 종류마다 따로다 — 다른 종류의 표식은 막지 않는다', () => {
        localStorage.setItem('otherSampleLogs_migrated', '1')
        open2027({ testSampleLogs: legacy })
        expect(get('testSampleLogs_2027')).toEqual(legacy)
    })

    it('빈 대장만 있으면(다른 해) 옛 자료는 아직 어느 대장에도 없으니 옮긴다', () => {
        open2027({ testSampleLogs: legacy, testSampleLogs_2026: [], testSampleLogs_2025: [] })
        expect(get('testSampleLogs_2027')).toEqual(legacy)
        expect(raw(MARK)).toBeTruthy()
    })

    it('연도 4자리가 아닌 키(표식·백업 등)는 대장으로 세지 않는다', () => {
        open2027({ testSampleLogs: legacy, testSampleLogs_backup: other })
        expect(get('testSampleLogs_2027')).toEqual(legacy)
    })

    it('내용 있는 연도 대장이 있으면 이미 옮긴 것으로 보고 표식만 남긴다', () => {
        open2027({ testSampleLogs: legacy, testSampleLogs_2026: other })
        expect(raw('testSampleLogs_2027')).toBeNull()
        expect(get('testSampleLogs_2026')).toEqual(other)
        expect(raw(MARK)).toBeTruthy()
    })

    it('이 연도 대장이 이미 있으면(빈 배열이라도) 덮어쓰지 않고, 옮기지 않았으니 표식도 남기지 않는다', () => {
        open2027({ testSampleLogs: legacy, testSampleLogs_2027: [] })
        expect(get('testSampleLogs_2027')).toEqual([])
        expect(raw(MARK)).toBeNull()
    })

    it('이 연도 대장이 손상된 JSON 이어도 덮어쓰지 않는다', () => {
        localStorage.setItem('testSampleLogs_2027', '{손상')
        open2027({ testSampleLogs: legacy })
        expect(raw('testSampleLogs_2027')).toBe('{손상')
        expect(raw(MARK)).toBeNull()
    })

    it('옛 키가 없거나 비었거나 손상됐으면 아무것도 만들지 않는다(표식도)', () => {
        open2027({})
        open2027({ testSampleLogs: [] })
        localStorage.setItem('testSampleLogs', '{손상')
        open2027()
        expect(raw('testSampleLogs_2027')).toBeNull()
        expect(raw(MARK)).toBeNull()
    })

    /** 지정한 키의 저장만 용량 초과로 실패시킨다 */
    function failWrites(match) {
        const real = localStorage.setItem
        return vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (match(k)) throw new DOMException('quota', 'QuotaExceededError')
            real(k, v)
        })
    }

    it('저장 실패 — 대장에 못 쓰면 표식을 남기지 않고 옛 자료도 그대로라, 다음 실행에 옮겨진다', () => {
        const spy = failWrites(k => k === 'testSampleLogs_2027')
        expect(() => open2027({ testSampleLogs: legacy })).toThrow()
        expect(raw('testSampleLogs_2027')).toBeNull()
        expect(raw(MARK)).toBeNull()
        expect(get('testSampleLogs')).toEqual(legacy)
        spy.mockRestore()
        open2027()
        expect(get('testSampleLogs_2027')).toEqual(legacy)
        expect(raw(MARK)).toBeTruthy()
    })

    it('일부 저장 실패 — 대장은 썼는데 표식을 못 써도 멈추지 않고, 다음 실행에 두 번 옮기지 않고 표식만 남긴다', () => {
        const spy = failWrites(k => k === MARK)
        expect(() => open2026({ testSampleLogs: legacy })).not.toThrow()
        expect(get('testSampleLogs_2026')).toEqual(legacy)
        expect(raw(MARK)).toBeNull()
        spy.mockRestore()
        put('testSampleLogs_2026', [legacy[1]]) // 그 사이 한 건을 지웠다
        open2027()
        expect(raw('testSampleLogs_2027')).toBeNull()
        expect(get('testSampleLogs_2026')).toEqual([legacy[1]])
        expect(raw(MARK)).toBeTruthy()
    })
})
