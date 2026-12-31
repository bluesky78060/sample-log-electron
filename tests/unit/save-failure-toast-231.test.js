// 저장 실패가 화면에 알려진다 (SAMPL-1-231 #12) — 이전에는 false 만 돌려주고 아무 말이 없었다
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// file-api 는 로드 시점에 Electron 여부를 고정한다
beforeAll(async () => { window.electronAPI = { isElectron: true }; await import('../../src/shared/file-api.js') })

describe('FileAPI.saveFile 실패 알림', () => {
    beforeEach(() => { window.showToast = vi.fn() })
    afterEach(() => { delete window.showToast })

    it('쓰기가 거부되면 이유와 함께 오류 토스트를 띄운다', async () => {
        window.electronAPI = {
            isElectron: true,
            saveFileDialog: vi.fn(async () => 'E:\\백업\\a.json'),
            writeFile: vi.fn(async () => ({ success: false, error: '허용되지 않은 경로입니다.' }))
        }
        const api = window.createFileAPI('test')
        expect(await api.saveFile('{}', 'a.json')).toBe(false)
        expect(window.showToast).toHaveBeenCalledWith(expect.stringContaining('허용되지 않은 경로입니다.'), 'error')
    })

    it('성공하면 토스트가 없다', async () => {
        window.electronAPI = { isElectron: true, saveFileDialog: async () => 'E:\\a.json', writeFile: async () => ({ success: true }) }
        expect(await window.createFileAPI('test').saveFile('{}', 'a.json')).toBe(true)
        expect(window.showToast).not.toHaveBeenCalled()
    })
})
