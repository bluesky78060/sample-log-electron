import { describe, it, expect, beforeAll, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// 한 시료 묶음 (SAMPL-1-200). 데이터 손실 위험(다른 시료에 결과가 들어감)이 있는 변경이라
// "묶이지 말아야 할 것이 묶이지 않는다"는 음성 테스트를 양성과 같은 비중으로 둔다.
/** @type {any} */ let SB
/** @type {any} */ let RG
/** @type {any} */ let SLR
/** @type {any} */ let Manager
/** @type {any} */ const W = window

beforeAll(async () => {
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/reception-group.js')
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/sublot-identity.js')   // 흙토람 하위필지 행 번호 (SAMPL-1-203)
    await import('../../src/soil/soil-result-importer.js')
    await import('../../src/heuktoram/preview-table.js')
    await import('../../src/heuktoram/heuktoram-result-importer.js')
    await import('../../src/soil/soil-result-rekey.js')
    SB = W.SampleBundle
    RG = W.ReceptionGroup
    SLR = W.SoilLogRecord
    const SRC = readFileSync(resolve(process.cwd(), 'src/heuktoram/heuktoram-script.js'), 'utf8')
    Manager = new Function(`${SRC}\nreturn HeuktoramManager;`)()   // eslint-disable-line no-new-func
})

/** 접수 레코드 (필지 1개·작물 1개) */
const rec = (id, rn, over = {}) => ({
    id, receptionNumber: rn, landClass1: '농가의뢰', groupId: 'G', sampleBundleId: '',
    parcels: [{ id: `p-${id}`, lotAddress: `내성리 ${rn}`, isMountain: false, subLots: [],
        crops: [{ name: '고추', area: '100' }], category: '밭', purpose: '', note: '' }],
    ...over
})

describe('SampleBundle — 기본', () => {
    it('bundleIdOf: 문자열만, 공백은 묶음 아님', () => {
        expect(SB.bundleIdOf({ sampleBundleId: ' b1 ' })).toBe('b1')
        expect(SB.bundleIdOf({ sampleBundleId: '' })).toBe('')
        expect(SB.bundleIdOf({ sampleBundleId: null })).toBe('')
        expect(SB.bundleIdOf({})).toBe('')
        expect(SB.bundleIdOf(null)).toBe('')
    })
    it('대표 = 가장 앞 번호 (가지번호까지)', () => {
        const m = [rec('a', '7'), rec('b', '5-1'), rec('c', '6'), rec('d', '5')]
        expect(SB.representativeOf(m).id).toBe('d')
        expect(SB.representativeOf(m.filter(l => l.id !== 'd')).id).toBe('b')
        expect(SB.representativeOf([rec('x', '10'), rec('y', '9')]).id).toBe('y') // 문자열 비교가 아니다
    })
    it('labelOf: 이어지면 5~7, 아니면 5, 7, 성토는 F', () => {
        expect(SB.labelOf([rec('a', '5'), rec('b', '5-1'), rec('c', '6'), rec('d', '7')])).toBe('5~7')
        expect(SB.labelOf([rec('a', '5'), rec('b', '7')])).toBe('5, 7')
        expect(SB.labelOf([rec('a', 'F3'), rec('b', 'F4')])).toBe('F3~F4')
        expect(SB.labelOf([rec('a', '5')])).toBe('5')
    })
    it('isTrivial: 본번 2개 미만이면 묶음 구실을 못 한다', () => {
        expect(SB.isTrivial([rec('a', '5'), rec('b', '5-1')])).toBe(true)
        expect(SB.isTrivial([rec('a', '5'), rec('b', '6')])).toBe(false)
    })
})

describe('SampleBundle — 폼 번호 → id', () => {
    it('필지 1개뿐인 묶음을 찾는다', () => {
        expect(SB.singletonBundles([1, 1, 2, 0])).toEqual([2])
        expect(SB.singletonBundles([1, 1, 2, 2])).toEqual([])
        expect(SB.singletonBundles([0, 0])).toEqual([])
    })
    it('묶음마다 다른 id, 같은 묶음은 같은 id, 묶음 없음은 빈 값', () => {
        let n = 0
        const ids = SB.resolveBundleIds([1, 2, 1, 0, 2], new Map(), () => `id${++n}`)
        expect(ids).toEqual(['id1', 'id2', 'id1', '', 'id2'])
    })
    it('되살린 번호는 예전 id를 잇고, 새 묶음은 예전 id와 겹치지 않는다', () => {
        const seq = ['old-1', 'fresh']
        const ids = SB.resolveBundleIds([1, 2], new Map([[1, 'old-1']]), () => /** @type {string} */ (seq.shift()))
        expect(ids).toEqual(['old-1', 'fresh'])
    })
    it('restoreBundleNos: 처음 나온 순서로 1, 2', () => {
        const r = SB.restoreBundleNos(['B', '', 'A', 'B', 'A'])
        expect(r.nos).toEqual([1, 0, 2, 1, 2])
        expect([...r.idsByNo.entries()]).toEqual([[1, 'B'], [2, 'A']])
    })
})

describe('SampleBundle.isResultSibling — 결과를 함께 쓰는 레코드', () => {
    it('같은 묶음이면 번호가 달라도 함께', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '7', { sampleBundleId: 'B1' }))).toBe(true)
    })
    it('🚨 음성: groupId만 같은 과거 다필지 접수는 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5'), rec('b', '6'))).toBe(false)
    })
    it('🚨 음성: 같은 접수의 묶음 1과 묶음 2는 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '7', { sampleBundleId: 'B2' }))).toBe(false)
    })
    it('묶음 안이어도 경지구분이 다르면 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }),
            rec('b', '6', { sampleBundleId: 'B1', landClass1: '공익직불제' }))).toBe(false)
    })
    it('기존 규칙 유지: 같은 본번(5, 5-1)은 묶음이 없어도 함께', () => {
        expect(SB.isResultSibling(rec('a', '5'), rec('b', '5-1'))).toBe(true)
    })
    it('🚨 음성: 본번이 같아도 서로 다른 묶음(동명이번호 접수)은 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }), rec('x', '5', { sampleBundleId: 'B2' }))).toBe(false)
    })
})

describe('ReceptionGroup — 완료를 묶음 단위로', () => {
    const logs = [
        rec('a', '5', { sampleBundleId: 'B1' }), rec('a1', '5-1', { sampleBundleId: 'B1' }),
        rec('b', '6', { sampleBundleId: 'B1' }),
        rec('c', '7', { sampleBundleId: 'B2' }), rec('d', '8', { sampleBundleId: 'B2' }),
        rec('e', '9')
    ]
    it('묶음 1 하나를 완료하면 묶음 1 전체(번호 달라도)', () => {
        expect(RG.findRelatedLogs(logs, logs[2]).map(l => l.id).sort()).toEqual(['a', 'a1', 'b'])
    })
    it('🚨 음성: 같은 접수(groupId)의 묶음 2·묶음 없는 번호는 함께 완료되지 않는다', () => {
        const ids = RG.findRelatedLogs(logs, logs[0]).map(l => l.id)
        expect(ids).not.toContain('c')
        expect(ids).not.toContain('e')
        expect(RG.findRelatedLogs(logs, logs[5]).map(l => l.id)).toEqual(['e'])
    })
    it('일괄 완료도 묶음까지 넓히고 다른 묶음은 넣지 않는다', () => {
        expect([...RG.computeBulkTargetIds(logs, ['d'])].sort()).toEqual(['c', 'd'])
        expect([...RG.computeBulkTargetIds(logs, ['e'])]).toEqual(['e'])
    })
})

describe('buildSoilLogRecord — sampleBundleId', () => {
    const parcel = { lotAddress: '내성리 1', subLots: [], crops: [{ name: '고추', area: '1' }] }
    it('묶음이 아니면 빈 값을 명시한다 (Firestore merge에서 옛 값이 남지 않게)', () => {
        const r = SLR.buildSoilLogRecord(parcel, { receptionNumber: '1', groupId: 'g', index: 0, totalParcels: 1 })
        expect(Object.prototype.hasOwnProperty.call(r, 'sampleBundleId')).toBe(true)
        expect(r.sampleBundleId).toBe('')
    })
    it('그룹 수정에서 묶음을 풀면 기존 값을 덮어 비운다', () => {
        const r = SLR.buildSoilLogRecord(parcel, { receptionNumber: '1', groupId: 'g', index: 0, totalParcels: 2,
            isGroupEdit: true, existingLog: { id: 'x', sampleBundleId: 'OLD' }, sampleBundleId: '' })
        expect(r.sampleBundleId).toBe('')
    })
    it('그룹 수정에서 undefined면(묶음을 고를 수 없는 화면) 기존 값을 잇는다', () => {
        const r = SLR.buildSoilLogRecord(parcel, { receptionNumber: '1', groupId: 'g', index: 0, totalParcels: 1,
            isGroupEdit: true, existingLog: { id: 'x', sampleBundleId: 'OLD' } })
        expect(r.sampleBundleId).toBe('OLD')
    })
})

describe('흙토람 결과 복사 (실제 HeuktoramManager.syncToSiblings)', () => {
    /** @param {Array<any>} logs @param {Set<string>|null} [pre] */
    function manager(logs, pre = null) {
        const m = Object.create(Manager.prototype)
        Object.assign(m, { selectedYear: '2027', testResults: {}, selectedKeys: new Set(),
            preSelectedLogIds: pre, sampleLogs: logs })
        m.resultFields = ['testDate', 'pH', 'organicMatter']
        m.fieldRanges = {}
        m.buildFlatRows()
        return m
    }
    const keyOf = (/** @type {any} */ m, /** @type {string} */ id) => m.allRows.find((/** @type {any} */ r) => r.log.id === id).key

    it('묶음 한 번호에 입력하면 묶인 번호 전체에 들어간다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }), rec('c', '7', { sampleBundleId: 'B1' })])
        m.handleCellEdit(keyOf(m, 'b'), 'pH', '6.2')
        expect(['a', 'b', 'c'].map(id => m.testResults[keyOf(m, id)]?.pH)).toEqual(['6.2', '6.2', '6.2'])
    })
    it('🚨 음성: groupId만 같은 과거 다필지 접수에는 복사되지 않는다', () => {
        const m = manager([rec('a', '5'), rec('b', '6'), rec('c', '7')])
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.2')
        expect(m.testResults[keyOf(m, 'b')]?.pH).toBeUndefined()
        expect(m.testResults[keyOf(m, 'c')]?.pH).toBeUndefined()
    })
    it('🚨 음성: 같은 접수의 묶음 1 결과가 묶음 2로 넘어가지 않는다', () => {
        const m = manager([
            rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }),
            rec('c', '7', { sampleBundleId: 'B2' }), rec('d', '8', { sampleBundleId: 'B2' })])
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.2')
        m.handleCellEdit(keyOf(m, 'd'), 'pH', '5.1')
        expect(['a', 'b', 'c', 'd'].map(id => m.testResults[keyOf(m, id)]?.pH)).toEqual(['6.2', '6.2', '5.1', '5.1'])
    })
    it('토양 목록에서 묶음 일부만 골라 열어도 화면에 없는 번호에 복사된다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })], new Set(['b']))
        expect(m.flatRows.map((/** @type {any} */ r) => r.log.id)).toEqual(['b'])
        m.handleCellEdit(keyOf(m, 'b'), 'pH', '6.0')
        expect(m.testResults[keyOf(m, 'a')]?.pH).toBe('6.0')
    })
    it('🚨 음성: 고르지 않은 다른 접수의 동명이번호(다른 묶음)에는 복사되지 않는다', () => {
        const m = manager([
            rec('a', '5', { groupId: 'G1', sampleBundleId: 'B1' }), rec('b', '6', { groupId: 'G1', sampleBundleId: 'B1' }),
            rec('x', '5', { groupId: 'G2', sampleBundleId: 'B2' }), rec('y', '9', { groupId: 'G2', sampleBundleId: 'B2' })],
        new Set(['a']))
        m.testResults[keyOf(m, 'x')] = { pH: '7.5' }
        m.testResults[keyOf(m, 'y')] = { pH: '7.5' }
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '5.5')
        expect(['a', 'b', 'x', 'y'].map(id => m.testResults[keyOf(m, id)]?.pH)).toEqual(['5.5', '5.5', '7.5', '7.5'])
    })
    it('🚨 음성: 화면 밖 행에는 본번이 같다는 이유만으로 복사하지 않는다 (묶음 없는 동명이번호)', () => {
        const m = manager([rec('a', '5', { groupId: 'G1' }), rec('x', '5', { groupId: 'G2' })], new Set(['a']))
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '5.5')
        expect(m.testResults[keyOf(m, 'x')]?.pH).toBeUndefined()
    })
    it('화면에 함께 있는 5·5-1은 지금처럼 함께 복사된다 (회귀)', () => {
        const m = manager([rec('a', '5'), rec('b', '5-1')], new Set(['a', 'b']))
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.6')
        expect(m.testResults[keyOf(m, 'b')]?.pH).toBe('6.6')
    })
    it('값을 지우면 묶음 전체에서 지워진다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })])
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.2')
        m.handleCellEdit(keyOf(m, 'b'), 'pH', '')
        expect(m.testResults[keyOf(m, 'a')].pH).toBe('')
    })
    it('옛 하위필지 레코드: 같은 레코드의 하위필지 행에는 지금처럼 복사된다 (회귀)', () => {
        const legacy = rec('a', '5')
        legacy.parcels[0].subLots = /** @type {any} */ ([{ lotAddress: '내성리 5-1', crops: [{ name: '콩', area: '1' }] }])
        const m = manager([legacy, rec('b', '6')])
        const rows = m.allRows.filter((/** @type {any} */ r) => r.log.id === 'a')
        expect(rows.length).toBe(2)
        m.handleCellEdit(rows[0].key, 'pH', '7.0')
        expect(m.testResults[rows[1].key].pH).toBe('7.0')
        expect(m.testResults[keyOf(m, 'b')]?.pH).toBeUndefined()
    })

    describe('reconcileBundleResults — 묶음에 나중에 넣은 번호 채우기', () => {
        it('빈 칸만 묶음 값으로 채우고, 값이 갈린 칸은 덮지 않고 알린다', () => {
            const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }), rec('c', '7', { sampleBundleId: 'B1' })])
            m.testResults[keyOf(m, 'a')] = { pH: '6.2', organicMatter: '20' }
            m.testResults[keyOf(m, 'b')] = { organicMatter: '25' }
            const out = m.reconcileBundleResults()
            expect(m.testResults[keyOf(m, 'b')].pH).toBe('6.2')
            expect(m.testResults[keyOf(m, 'c')].pH).toBe('6.2')
            expect(m.testResults[keyOf(m, 'b')].organicMatter).toBe('25') // 덮지 않는다
            expect(m.testResults[keyOf(m, 'c')]?.organicMatter).toBeUndefined()
            expect(out.conflicts).toEqual([{ label: '5~7', field: 'organicMatter' }])
        })
        it('🚨 음성: 같은 묶음 id라도 경지구분이 다르면 채우지 않고 충돌로 알린다', () => {
            const m = manager([rec('a', '5', { sampleBundleId: 'B' }), rec('b', '6', { sampleBundleId: 'B', landClass1: '공익직불제' })])
            m.testResults[keyOf(m, 'a')] = { pH: '6.2' }
            const out = m.reconcileBundleResults()
            expect(m.testResults[keyOf(m, 'b')]?.pH).toBeUndefined()
            expect(out.filled).toBe(0)
            expect(out.conflicts.length).toBeGreaterThan(0)
        })
        it('🚨 음성: groupId만 같은 레코드는 채우지 않는다', () => {
            const m = manager([rec('a', '5'), rec('b', '6')])
            m.testResults[keyOf(m, 'a')] = { pH: '6.2' }
            m.reconcileBundleResults()
            expect(m.testResults[keyOf(m, 'b')]).toBeUndefined()
        })
    })
})

describe('흙토람 결과 엑셀 가져오기 — 묶음 충돌', () => {
    /** @param {Array<any>} logs @param {Array<Array<string>>} rows @param {Object} [existing] */
    function preview(logs, rows, existing = {}) {
        const m = Object.create(Manager.prototype)
        Object.assign(m, { selectedYear: '2027', testResults: existing, selectedKeys: new Set(), preSelectedLogIds: null, sampleLogs: logs })
        m.resultFields = ['pH']
        m.fieldRanges = {}
        m.buildFlatRows()
        // 화면이 쓰는 설정(setupResultImporter)을 그대로 쓴다 — 배선(bundleOf·getSiblingRows)까지 시험한다.
        // init()만 DOM을 묶으므로 막는다.
        const Real = W.HeuktoramResultImporter
        W.HeuktoramResultImporter = class extends Real { init() {} }
        try { m.setupResultImporter() } finally { W.HeuktoramResultImporter = Real }
        const imp = m.resultImporter
        imp._parseInput = () => ({ rows, headers: [], maxCol: 2 })
        imp._state.matchKeyCol = 0
        imp._state.fieldMapping = { pH: 1 }
        imp._recomputePreview()
        return imp._state.preview
    }
    const bundled = () => [rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }),
        rec('c', '7', { sampleBundleId: 'B2' }), rec('d', '8', { sampleBundleId: 'B2' })]

    it('묶음 안 번호끼리 값이 다르면 그 칸은 저장하지 않고 경고', () => {
        const p = preview(bundled(), [['5', '6.2'], ['6', '5.8'], ['7', '5.0']])
        const by = Object.fromEntries(p.matched.map((/** @type {any} */ x) => [x.sampleNumber, x.willApply]))
        expect(by).toEqual({ 5: false, 6: false, 7: true })
        expect(p.warnings.join(' ')).toContain('pH(5: 6.2, 6: 5.8)')
        expect(p.stats.matchedCells).toBe(1)
    })
    it('🚨 음성: 다른 묶음(같은 접수)끼리 값이 달라도 충돌이 아니다', () => {
        const p = preview(bundled(), [['5', '6.2'], ['7', '5.0']])
        expect(p.matched.every((/** @type {any} */ x) => x.willApply)).toBe(true)
        expect(p.warnings.length).toBe(0)
    })
    it('🚨 음성: groupId만 같은 레코드끼리 값이 달라도 충돌이 아니다', () => {
        const p = preview([rec('a', '5'), rec('b', '6')], [['5', '6.2'], ['6', '5.8']])
        expect(p.matched.every((/** @type {any} */ x) => x.willApply)).toBe(true)
    })
    it('미리보기 뒤 다른 창 변경으로 다시 읽었거나 다시 읽기 직전이면 저장하지 않는다 (SAMPL-1-202)', () => {
        const m = Object.create(Manager.prototype)
        Object.assign(m, { selectedYear: '2027', testResults: {}, selectedKeys: new Set(), preSelectedLogIds: null, sampleLogs: [rec('a', '5')] })
        m.resultFields = ['pH']
        m.fieldRanges = {}
        m.buildFlatRows()
        m.saveTestResults = vi.fn()
        m.render = () => {}
        m.validateAllRanges = () => {}
        const Real = W.HeuktoramResultImporter
        W.HeuktoramResultImporter = class extends Real { init() {} close() {} }
        try { m.setupResultImporter() } finally { W.HeuktoramResultImporter = Real }
        const imp = m.resultImporter
        imp._parseInput = () => ({ rows: [['5', '6.2']], headers: [], maxCol: 2 })
        imp._renderPreview = () => {}
        imp._state.matchKeyCol = 0
        imp._state.fieldMapping = { pH: 1 }
        imp._recomputePreview()
        m._reloadPending = true                       // 다시 읽기 직전
        imp._commit()
        expect(m.saveTestResults).not.toHaveBeenCalled()
        m._reloadPending = false
        m._dataVersion = (m._dataVersion || 0) + 1     // 미리보기 뒤에 다시 읽음
        imp._commit()
        expect(m.saveTestResults).not.toHaveBeenCalled()
        expect(Object.keys(m.testResults)).toEqual([])
    })
    it('묶인 다른 번호에 이미 다른 값이 있으면 기존값 충돌로 잡힌다(빈칸만 채우기에서 덮지 않게)', () => {
        const logs = bundled()
        const m0 = Object.create(Manager.prototype)
        Object.assign(m0, { sampleLogs: logs, preSelectedLogIds: null })
        m0.buildFlatRows()
        const keyB = m0.allRows.find((/** @type {any} */ r) => r.log.id === 'b').key
        const p = preview(logs, [['5', '6.2']], { [keyB]: { pH: '5.5' } })
        expect(p.matched[0].hasConflict).toBe(true)
        expect(p.matched[0].oldValue).toBe('5.5')
    })
})

describe('접수대장 가져오기 — 「묶음」 열 왕복', () => {
    const fns = () => W.SoilResultImporter._fns
    const run = (/** @type {Array<Array<string>>} */ rows) => fns().computePreview({
        rows, mapping: { receptionNumber: 0, name: 1, lotAddress: 2, sampleBundle: 3 }, logs: []
    })

    it('「묶음」 헤더를 자동 매핑한다', () => {
        expect(fns().computeAutoMapping(['접수번호', '성명', '필지 주소', '묶음']).sampleBundle).toBe(3)
    })
    it('같은 값끼리 묶고, 두 묶음은 따로, 묶음 없는 행은 그대로', () => {
        const p = run([
            ['5', '홍', '내성리 1', '5~6'], ['6', '홍', '내성리 2', '5~6'],
            ['7', '홍', '내성리 3', '7~8'], ['8', '홍', '내성리 4', '7~8'], ['9', '홍', '내성리 5', '']])
        expect(p.items.map((/** @type {any} */ it) => it.bundleKey ?? '')).toEqual(['5~6', '5~6', '7~8', '7~8', ''])
        expect(p.stats.bundles).toBe(2)
        const plan = fns().planImportGroups(p.items)
        const roots = p.items.map((/** @type {any} */ it) => plan.get(it)?.root ?? '')
        expect(roots[0]).toBe(roots[1])
        expect(roots[2]).toBe(roots[3])
        expect(roots[0]).not.toBe(roots[2])
        expect(roots[4]).toBe('')
        // 그룹 수정이 두 번호를 한 카드로 합치지 않도록 필지 자리가 다르다
        expect(p.items.slice(0, 2).map((/** @type {any} */ it) => plan.get(it).parcelIndex)).toEqual([1, 2])
    })
    it('작물 분할(5, 5-1)과 묶음이 겹치면 한 접수로 합치고 5·5-1은 같은 필지 자리', () => {
        const p = run([['5', '홍', '내성리 1', '5~6'], ['5-1', '홍', '내성리 1', '5~6'], ['6', '홍', '내성리 2', '5~6']])
        const plan = fns().planImportGroups(p.items)
        const slots = p.items.map((/** @type {any} */ it) => plan.get(it))
        expect(new Set(slots.map((/** @type {any} */ s) => s.root)).size).toBe(1)
        expect(slots.map((/** @type {any} */ s) => s.parcelIndex)).toEqual([1, 1, 2])
    })
    it('번호가 하나뿐인 묶음(일부만 내보낸 대장)은 묶지 않고 알린다', () => {
        const p = run([['5', '홍', '내성리 1', '5~6'], ['9', '홍', '내성리 5', '']])
        expect(p.items[0].bundleKey).toBeUndefined()
        expect(p.droppedBundles).toEqual(['5~6'])
    })
})

describe('흙토람 내보내기 — 묶음은 지번마다 자기 번호의 「필지」 행 (소유자 결정 5)', () => {
    /** @param {Array<any>} logs */
    function rowsOut(logs, pick = (/** @type {any} */ _r) => true) {
        const m = Object.create(Manager.prototype)
        Object.assign(m, { selectedYear: '2027', testResults: {}, selectedKeys: new Set(), preSelectedLogIds: null,
            collectYearInput: { value: '2027' }, sampleLogs: logs })
        m.resultFields = ['pH']
        m.fieldRanges = {}
        m.buildFlatRows()
        m.handleCellEdit(m.allRows[0].key, 'pH', '6.2')
        const data = m.buildWorksheetData(m.flatRows.filter(pick))
        return data.slice(4).map((/** @type {Array<any>} */ r) => ({ kind: r[0], no: r[7], pH: r[34] }))
    }
    it('5, 6, 7 묶음 → 필지 5·6·7 각자 번호, 결과는 같다', () => {
        const out = rowsOut([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }), rec('c', '7', { sampleBundleId: 'B1' })])
        expect(out).toEqual([
            { kind: '필지', no: '5', pH: '6.2' }, { kind: '필지', no: '6', pH: '6.2' }, { kind: '필지', no: '7', pH: '6.2' }])
    })
    it('일부만 골라 내보내면 고른 행만 나간다 (묶음 자동 확장 안 함)', () => {
        const out = rowsOut([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })],
            (r) => r.log.id === 'b')
        expect(out).toEqual([{ kind: '필지', no: '6', pH: '6.2' }])
    })
    it('작물 분할 5-1은 지금처럼 「하위필지」 + 본번 5 (회귀)', () => {
        const out = rowsOut([rec('a', '5', { sampleBundleId: 'B1' }), rec('a1', '5-1', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })])
        expect(out.map(o => [o.kind, o.no])).toEqual([['필지', '5'], ['하위필지', '5'], ['필지', '6']])
    })
    it('옛 하위필지 레코드는 지금처럼 필지 + 하위필지, 시료번호는 본번 (회귀)', () => {
        const legacy = rec('a', '5')
        legacy.parcels[0].subLots = /** @type {any} */ ([{ lotAddress: '내성리 5-1', crops: [{ name: '콩', area: '1' }] }])
        const out = rowsOut([legacy])
        expect(out).toEqual([{ kind: '필지', no: '5', pH: '6.2' }, { kind: '하위필지', no: '5', pH: '6.2' }])
    })
})
