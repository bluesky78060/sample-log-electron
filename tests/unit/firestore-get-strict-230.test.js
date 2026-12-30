import { describe, it, expect, beforeAll } from 'vitest'

// SAMPL-1-230: 조회 실패를 「문서 없음」과 구별한다 — 구별 못 하면 목록 수정이 결과 전체를 올려 다른 PC의 수정을 덮는다
let mode
beforeAll(async () => {
    const docRef = { get: async () => {
        if (mode === 'error') throw new Error('unavailable')
        return mode === 'missing' ? { exists: false } : { exists: true, id: 'L1', data: () => ({ moisture: '50' }) }
    } }
    window.firebaseConfig = { isEnabled: () => true, getDb: () => ({ collection: () => ({ doc: () => docRef }) }) }
    window.logger = { error: () => {}, info: () => {}, warn: () => {}, debug: () => {} }
    await import('../../src/shared/firestore-db.js')
})

describe('firestoreDb.get strict', () => {
    it('기본 호출은 예전처럼 실패해도 null', async () => {
        mode = 'error'
        expect(await window.firestoreDb.get('compostTestResults', 2027, 'L1')).toBeNull()
    })
    it('strict 이면 조회 실패를 던진다', async () => {
        mode = 'error'
        await expect(window.firestoreDb.get('compostTestResults', 2027, 'L1', { strict: true })).rejects.toThrow()
    })
    it('strict 여도 확인된 문서 없음은 null, 있으면 문서', async () => {
        mode = 'missing'
        expect(await window.firestoreDb.get('compostTestResults', 2027, 'L1', { strict: true })).toBeNull()
        mode = 'ok'
        expect(await window.firestoreDb.get('compostTestResults', 2027, 'L1', { strict: true })).toMatchObject({ id: 'L1' })
    })
})
