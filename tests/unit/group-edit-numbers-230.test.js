import { describe, it, expect, beforeAll } from 'vitest'

// SAMPL-1-230 감사 4: 묶음에서 한 건을 지운 뒤 다른 칸만 고쳐도 접수번호가 당겨지던 것
let nums
beforeAll(async () => {
    await import('../../src/soil/soil-log-record.js')
    nums = window.SoilLogRecord.groupEditBaseNumbers
})

describe('groupEditBaseNumbers', () => {
    it('5·6·7에서 6을 지운 뒤 기준번호를 그대로 두면 5·7을 지킨다', () => {
        expect(nums(['5', '7'], '5', '5')).toEqual(['5', '7'])
    })
    it('새로 더한 필지는 가장 큰 번호 다음을 받는다', () => {
        expect(nums(['5', undefined, '7', undefined], '5', '5')).toEqual(['5', '8', '7', '9'])
    })
    it('F 번호도 그대로 지킨다', () => {
        expect(nums(['F3', 'F5', undefined], 'F3', 'F3')).toEqual(['F3', 'F5', 'F6'])
    })
    it('기준번호를 바꾸면 그 번호부터 차례로 매긴다', () => {
        expect(nums(['5', '7'], '10', '5')).toEqual(['10', '11'])
    })
})
