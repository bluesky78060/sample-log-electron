// @ts-check
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// SAMPL-1-206: soil PR #15 리뷰의 두 결함이 electron 에도 있는지 확인 (흙토람 대표 필지 행 · 옛 subLotTarget 이관)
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
    g.BaseSampleManager = g.BaseSampleManager || class {}
    const soilSrc = read('src/soil/soil-script.js').replace(/^import .*$/gm, '')
    const Soil = new Function(`${soilSrc}\nreturn SoilSampleManager;`)()   // eslint-disable-line no-new-func
    soil = Object.create(Soil.prototype)
    const heukSrc = read('src/heuktoram/heuktoram-script.js').replace(/^import .*$/gm, '')
    const Heuk = new Function(`${heukSrc}\nreturn HeuktoramManager;`)()   // eslint-disable-line no-new-func
    heuk = Object.create(Heuk.prototype)
})


const log = (parcel) => ({ id: 'L1', receptionNumber: '5', parcels: [parcel] })

describe('흙토람 대표 필지 행 (빈 parcel.crops)', () => {
    it('상위 작물이 모두 하위필지로 배정돼 parcel.crops 가 빈 배열이어도 대표 필지 행이 남는다', () => {
        const rows = heuk._rowsForLog(log({
            lotAddress: '내성리 1', crops: [],
            subLots: [{ lotAddress: '내성리 1-1', crops: [{ name: '고추', area: '10' }] }],
        }))
        const parent = rows.filter(r => !r.isSubLot || r.subLotIdx < 0)
        expect(parent.length, '대표 필지 행이 사라졌다').toBeGreaterThan(0)
        expect(rows.map(r => r.displayNumber)).toEqual(['5', '5-1'])
    })
})

describe('옛 parcel.crops[].subLotTarget 이관', () => {
    /** @returns {any[]} */
    const legacy = () => [{
        lotAddress: '내성리 1',
        crops: [{ name: '고추', area: '10', subLotTarget: '내성리 1-1' }, { name: '마늘', area: '5', subLotTarget: 'all' }],
        subLots: [{ lotAddress: '내성리 1-1', crops: [] }],
    }]

    it('작물 모달을 열지 않아도 읽을 때 subLot.crops 로 옮겨진다 (토양 로드 훅·흙토람 loadSampleLogs 공통 경로)', () => {
        const parcels = legacy()
        expect(S.migrateParcels(parcels)).toBe(1)
        expect(parcels[0].crops.map(c => c.name)).toEqual(['마늘'])
        expect(parcels[0].subLots[0].crops.map(c => c.name)).toEqual(['고추'])
    })

    it('⚠️ 이관하면 흙토람 결과 행 키(자리 순서)가 밀린다 — 이관 전 키로 저장된 결과가 다른 작물에 붙는다', () => {
        /** @type {Array<[string, string|undefined]>} */
        const before = heuk._rowsForLog(log({ ...legacy()[0] })).map(r => [r.key, r.crop?.name])
        const parcels = legacy()
        S.migrateParcels(parcels)
        /** @type {Array<[string, string|undefined]>} */
        const after = heuk._rowsForLog(log(parcels[0])).map(r => [r.key, r.crop?.name])
        console.log('이관 전', JSON.stringify(before), '이관 후', JSON.stringify(after))
        // 고추의 결과는 이관 전 `L1_0_c0` 에 저장됐다 — 이관 뒤 그 키는 마늘이다
        const keyOfPepperBefore = /** @type {[string, string|undefined]} */ (before.find(([, n]) => n === '고추'))[0]
        const nameAtThatKeyAfter = after.find(([k]) => k === keyOfPepperBefore)?.[1]
        expect(nameAtThatKeyAfter).toBe('마늘')
    })
})
