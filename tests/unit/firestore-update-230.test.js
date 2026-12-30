import { describe, it, expect, beforeAll } from 'vitest'

// SAMPL-1-230: update 는 문서가 없으면 not-found 로 실패해야 한다 — 반쪽 문서를 만들지 않고 호출자가 전체 업로드로 갈 수 있게
let mode, sent
beforeAll(async () => {
    const docRef = { update: async (data) => {
        if (mode === 'missing') throw Object.assign(new Error('No document to update'), { code: 'not-found' })
        sent = data
    } }
    window.firebaseConfig = { isEnabled: () => true, getDb: () => ({ collection: () => ({ doc: () => docRef }) }) }
    window.logger = { error: () => {}, info: () => {}, warn: () => {}, debug: () => {} }
    await import('../../src/shared/firestore-db.js')
})

describe('firestoreDb.update', () => {
    it('있는 문서에는 준 필드만 쓴다', async () => {
        mode = 'ok'
        await window.firestoreDb.update('compostTestResults', 2027, 'L1', { moisture: '60' })
        expect(Object.keys(sent).sort()).toEqual(['moisture', 'syncedAt', 'updatedAt'])
        expect(sent.moisture).toBe('60')
    })
    it('문서가 없으면 not-found 를 그대로 던진다', async () => {
        mode = 'missing'
        await expect(window.firestoreDb.update('compostTestResults', 2027, 'L1', { moisture: '60' })).rejects.toMatchObject({ code: 'not-found' })
    })
})
