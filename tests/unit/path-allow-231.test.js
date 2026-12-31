// 저장 창에서 고른 USB 경로·드라이브 루트 자동저장 폴더가 막히지 않는다 (SAMPL-1-231 #12)
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { createRequire } from 'node:module'
const { isInsideDir } = createRequire(import.meta.url)('../../src/shared/path-allow.js')

describe('isInsideDir (win32)', () => {
    const w = path.win32
    it('드라이브 루트 안의 파일은 허용한다 — startsWith(dir + sep) 는 E:\\\\ 가 돼 실패했다', () => {
        expect(isInsideDir('E:\\', 'E:\\백업\\auto-save.json', w)).toBe(true)
        expect(isInsideDir('E:\\', 'E:\\auto-save.json', w)).toBe(true)
    })
    it('같은 경로·하위는 허용, 대소문자는 구분하지 않는다', () => {
        expect(isInsideDir('C:\\Users\\a\\Documents', 'c:\\users\\a\\documents\\x.json', w)).toBe(true)
        expect(isInsideDir('E:\\a.json', 'E:\\a.json', w)).toBe(true)
    })
    it('다른 드라이브·형제·상위·접두어만 같은 폴더는 거부한다', () => {
        expect(isInsideDir('E:\\', 'F:\\x.json', w)).toBe(false)
        expect(isInsideDir('C:\\Users\\a\\Documents', 'C:\\Users\\a\\Documents2\\x.json', w)).toBe(false)
        expect(isInsideDir('C:\\Users\\a\\Documents', 'C:\\Users\\a\\x.json', w)).toBe(false)
        expect(isInsideDir('C:\\Users\\a\\Documents', 'C:\\Windows\\x.json', w)).toBe(false)
    })
    it('..로 시작하는 이름의 폴더는 상위 이동으로 오인하지 않는다', () => {
        expect(isInsideDir('E:\\', 'E:\\..백업\\x.json', w)).toBe(true)
    })
})

describe('isInsideDir (posix)', () => {
    it('루트와 일반 폴더', () => {
        expect(isInsideDir('/', '/Volumes/USB/a.json', path.posix)).toBe(true)
        expect(isInsideDir('/Users/a', '/Users/ab/x', path.posix)).toBe(false)
    })
})
