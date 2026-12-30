// @ts-check
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// SAMPL-1-203: 옛 하위필지 결함 5건 + 설정 「하위필지 접수」
// 합성 데이터만 쓴다.

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8')

/** @type {any} */ let R
/** @type {any} */ let S
/** @type {any} */ let Setting
/** @type {any} */ let soil
/** @type {any} */ let heuk

beforeAll(async () => {
    // @ts-ignore - 전역 IIFE 스크립트라 export가 없다
    await import('../../src/soil/sublot-identity.js')
    // @ts-ignore - 전역 IIFE 스크립트라 export가 없다
    await import('../../src/soil/soil-log-record.js')
    // @ts-ignore - 전역 IIFE 스크립트라 export가 없다
    await import('../../src/soil/sublot-setting.js')
    const w = /** @type {any} */ (globalThis.window)
    R = w.SoilLogRecord
    S = w.SubLotIdentity
    Setting = w.SubLotSetting

    // 생성자는 DOM 초기화를 하므로 프로토타입만 쓴다
    const g = /** @type {any} */ (globalThis)
    g.BaseSampleManager = g.BaseSampleManager || class { rowRef(/** @type {any} */ l) { return String(l.id) } static today() { return '2027-01-02' } } // 목록 평탄화가 행 값(SAMPL-1-219)을 쓴다
    const soilSrc = read('src/soil/soil-script.js').replace(/^import .*$/gm, '')
    const Soil = new Function(`${soilSrc}\nreturn SoilSampleManager;`)()   // eslint-disable-line no-new-func
    soil = Object.create(Soil.prototype)
    const heukSrc = read('src/heuktoram/heuktoram-script.js').replace(/^import .*$/gm, '')
    const Heuk = new Function(`${heukSrc}\nreturn HeuktoramManager;`)()   // eslint-disable-line no-new-func
    heuk = Object.create(Heuk.prototype)
})

/** 상위 작물 2개 + 하위1 작물 2개 + 하위2 작물 1개 (설계 보고서의 재현 데이터) */
const sublotLog = () => ({
    id: 'L1', receptionNumber: '5', name: '홍', parcels: [{
        lotAddress: '내성리 100', isMountain: true,
        crops: [{ name: '고추', area: '100' }, { name: '배추', area: '50', unit: 'pyeong' }],
        subLots: [
            { lotAddress: '내성리 100-1', crops: [{ name: '마늘', area: '30' }, { name: '무', area: '20' }] },
            { lotAddress: '내성리 100-2', crops: [{ name: '깨', area: '10', unit: 'pyeong' }] },
        ],
    }],
})

describe('결함 1 — 흙토람 -N 번호가 목록과 같다', () => {
    it('흙토람 행 번호가 목록 번호와 같은 규칙이다(하위필지 순번)', () => {
        const rows = heuk._rowsForLog(sublotLog())
        expect(rows.map(r => r.displayNumber)).toEqual(['5', '5', '5-1', '5-1', '5-2'])
        const list = soil.flattenLogsForTable([sublotLog()])
        // 목록 행마다 그 지번의 흙토람 행 번호가 같다
        const byAddr = new Map(rows.map(r => [r.subLot ? r.subLot.lotAddress : '내성리 100 (산)', r.displayNumber]))
        list.forEach(l => expect(byAddr.get(l._lotAddress), l._lotAddress).toBe(l._displayNumber))
    })

    it('결과 저장 키와 필지구분은 바뀌지 않는다(자리 순서 키)', () => {
        const rows = heuk._rowsForLog(sublotLog())
        expect(rows.map(r => r.key)).toEqual(['L1_0_c0', 'L1_0_c1', 'L1_0_s0_c0', 'L1_0_s0_c1', 'L1_0_s1_c0'])
        expect(rows.map(r => r.isSubLot)).toEqual([false, true, true, true, true])
        expect(rows.map(r => heuk.sampleNumberOf(r))).toEqual(['5', '5', '5', '5', '5'])
    })
})

describe('결함 2 — 하위 행의 선택·완료·삭제', () => {
    it('목록은 접수 첫 행과 딸린 하위필지 행을 구분한다', () => {
        const list = soil.flattenLogsForTable([sublotLog()])
        // 렌더링은 _isFirstRow === false인 행에 선택·완료·삭제를 두지 않는다 (e2e sublot-setting.spec.js가 화면을 본다)
        expect(list.map(r => r._isFirstRow)).toEqual([true, false, false])
        expect(list.map(r => r._displayNumber)).toEqual(['5', '5-1', '5-2'])
    })

    it('삭제 확인 문구가 함께 지워질 하위필지를 적는다', () => {
        const text = soil.deleteConfirmText(sublotLog())
        expect(text).toContain('하위필지 2개(5-1, 5-2)도 함께 삭제')
        expect(soil.deleteConfirmText({ receptionNumber: '6', parcels: [{ subLots: [] }] })).toBe('정말 삭제하시겠습니까?')
    })
})

describe('결함 3 — 등록결과에 하위필지 작물·면적이 나온다', () => {
    it('하위필지마다 번호·지번·작물·단위를 싣는다', () => {
        const v = R.registrationParcelView(sublotLog().parcels[0], '5')
        expect(v.crops).toEqual([
            { name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'pyeong' },
        ])
        expect(v.subLots).toEqual([
            { number: '5-1', lotAddress: '내성리 100-1', crops: [{ name: '마늘', area: '30', unit: 'm2' }, { name: '무', area: '20', unit: 'm2' }] },
            { number: '5-2', lotAddress: '내성리 100-2', crops: [{ name: '깨', area: '10', unit: 'pyeong' }] },
        ])
    })

    it('문자열 하위필지(구 데이터)도 주소를 싣는다', () => {
        const v = R.registrationParcelView({ crops: [], subLots: ['내성리 9'] }, '7')
        expect(v.subLots).toEqual([{ number: '7-1', lotAddress: '내성리 9', crops: [] }])
    })
})

describe('결함 4 — 접수대장 왕복', () => {
    const imported = () => {
        soil.sampleLogs = []
        soil.log = () => {}
        soil.selectedYear = 2026
        return soil.addImportedRecord({
            receptionNumber: '5', name: '홍', lotAddress: '내성리 100 (산)', cropsDisplay: '고추, 배추', area: '150',
            subLots: [{ lotAddress: '내성리 100-1', cropsDisplay: '마늘, 무', area: '50' }],
        }, { defer: true })
    }

    it('(산)은 산 표시로 돌아오고 주소에 남지 않는다', () => {
        const p = imported().parcels[0]
        expect(p.lotAddress).toBe('내성리 100')
        expect(p.isMountain).toBe(true)
    })

    it('작물은 하나씩 나뉘고 면적 합은 첫 작물에 둔다', () => {
        const rec = imported()
        const p = rec.parcels[0]
        expect(p.crops.map(c => c.name)).toEqual(['고추', '배추'])
        expect(p.crops[0].area).toBe('150')
        expect(p.subLots[0].crops.map(c => c.name)).toEqual(['마늘', '무'])
        expect(rec.cropsDisplay).toBe('고추, 배추')
        expect(rec.area).toBe('150')
    })

    it('작물명 없이 면적만 온 행은 면적을 잃지 않는다', () => {
        soil.sampleLogs = []
        const rec = soil.addImportedRecord({ receptionNumber: '8', name: '홍', lotAddress: '내성리 8', cropsDisplay: '', area: '70' }, { defer: true })
        expect(rec.area).toBe('70')
        expect(rec.parcels[0].crops).toEqual([])
    })

    it('산 표시 없는 주소는 그대로다', () => {
        expect(R.splitMountainSuffix('내성리 산 12')).toEqual({ lotAddress: '내성리 산 12', isMountain: false })
    })
})

describe('결함 5 — 평은 ㎡로 환산해 더한다(3.3058, 흙토람과 같음)', () => {
    it('레코드 area: 100㎡ + 50평 = 265', () => {
        const parcel = { lotAddress: 'a', isMountain: false, subLots: [], category: '', purpose: '', note: '',
            crops: [{ name: '고추', area: '100' }, { name: '배추', area: '50', unit: 'pyeong' }] }
        const r = R.buildSoilLogRecord(parcel, { receptionNumber: '5', commonData: {}, groupId: 'g', index: 0, totalParcels: 1 })
        expect(r.area).toBe(String(100 + Math.round(50 * 3.3058)))
    })

    it('분할 레코드의 평 작물도 ㎡로 적는다', () => {
        const parcel = { lotAddress: 'a', isMountain: false, subLots: [], category: '', purpose: '', note: '', crops: [] }
        const r = R.buildSoilLogRecord(parcel, { receptionNumber: '5-1', commonData: {}, groupId: 'g', index: 0, totalParcels: 1,
            crop: { name: '깨', area: '10', unit: 'pyeong' }, cropIndex: 1 })
        expect(r.area).toBe(String(Math.round(10 * 3.3058)))
    })

    it('흙토람과 같은 환산값이다', () => {
        expect(read('src/heuktoram/heuktoram-script.js')).toContain(`const PYEONG_TO_SQM = ${R.PYEONG_TO_SQM};`)
    })
})

describe('설정 「하위필지 접수」', () => {
    const mem = () => {
        const m = new Map()
        return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }
    }

    it('기본은 끔이고 app_* 키에 PC별로 저장한다', () => {
        const st = mem()
        expect(Setting.KEY).toBe('app_soil_sublots')
        expect(Setting.isEnabled(st)).toBe(false)
        Setting.setEnabled(st, true)
        expect(Setting.isEnabled(st)).toBe(true)
        Setting.setEnabled(st, false)
        expect(st.m.size).toBe(0)
    })

    it('끄면 새 필지에는 입력칸이 없고, 하위필지가 이미 있으면 계속 보인다', () => {
        expect(Setting.showInputFor({ subLots: [] }, false)).toBe(false)
        expect(Setting.showInputFor({ subLots: [] }, true)).toBe(true)
        expect(Setting.showInputFor({ subLots: [{ lotAddress: 'x', crops: [] }] }, false)).toBe(true)
    })

    it('클라우드 동기화 경로에 키가 없다', () => {
        for (const f of ['src/shared/firestore-db.js', 'src/shared/storage-manager.js', 'src/shared/sync-utils.js']) {
            expect(read(f), f).not.toContain('app_soil_sublots')
        }
    })
})
