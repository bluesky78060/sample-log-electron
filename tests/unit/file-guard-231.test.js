// 파일 경로 검증: 저장 창 선택은 선택 당시 대상에만, settings.json 은 일반 쓰기로 못 바꾼다 (SAMPL-1-231 리뷰)
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const { createFileGuard } = createRequire(import.meta.url)('../../src/shared/file-guard.js')

const SENDER = 1
const W = (senderId = SENDER) => ({ forWrite: true, senderId })
let root, userData, usb, secret, guard, settingsPath, autoSaveFolder

beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'guard231-')))
    userData = path.join(root, 'userData'); usb = path.join(root, 'usb'); secret = path.join(root, 'secret')
    for (const d of [userData, usb, secret]) fs.mkdirSync(d)
    settingsPath = path.join(userData, 'settings.json')
    fs.writeFileSync(settingsPath, '{}')
    autoSaveFolder = null
    guard = createFileGuard({
        fs, path, getSettingsPath: () => settingsPath,
        getAllowedDirs: () => [userData, ...(autoSaveFolder ? [autoSaveFolder] : [])]
    })
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const ok = async (f, o) => (await guard.validateFilePath(f, o)).valid

describe('정상 사용은 막히지 않는다', () => {
    it('허용 폴더 안 파일은 읽기·쓰기 모두 된다', async () => {
        const f = path.join(userData, 'auto-save.json')
        expect(await ok(f, W())).toBe(true)
        expect(await ok(f)).toBe(true)
    })
    it('자동 저장 폴더로 고른 폴더(USB)는 허용된다', async () => {
        autoSaveFolder = usb
        expect(await ok(path.join(usb, 'a.json'), W())).toBe(true)
    })
    it('저장 창에서 고른 USB 파일은 쓸 수 있다 (새 파일·기존 파일)', async () => {
        const fresh = path.join(usb, 'new.json')
        await guard.grantSaveTarget(SENDER, fresh)
        expect(await ok(fresh, W())).toBe(true)
        const old = path.join(usb, 'old.json'); fs.writeFileSync(old, 'x')
        await guard.grantSaveTarget(SENDER, old)
        expect(await ok(old, W())).toBe(true)
    })
})

describe('저장 창 선택 권한의 범위', () => {
    it('고르지 않은 경로·읽기·다른 창·다른 파일·사용 후에는 거부한다', async () => {
        const f = path.join(usb, 'a.json')
        expect(await ok(f, W())).toBe(false)
        await guard.grantSaveTarget(SENDER, f)
        expect(await ok(f)).toBe(false)
        expect(await ok(f, W(2))).toBe(false)
        expect(await ok(path.join(usb, 'b.json'), W())).toBe(false)
        guard.consumeSaveGrant(SENDER, f)
        expect(await ok(f, W())).toBe(false)
    })
    it.skipIf(process.platform === 'win32')('선택 뒤 심볼릭 링크로 바뀌면 링크 대상을 덮지 못한다', async () => {
        const f = path.join(usb, 'export.json'); fs.writeFileSync(f, 'x')
        await guard.grantSaveTarget(SENDER, f)
        const victim = path.join(secret, 'victim.txt'); fs.writeFileSync(victim, 'keep')
        fs.rmSync(f); fs.symlinkSync(victim, f)
        expect(await ok(f, W())).toBe(false)
    })
    it.skipIf(process.platform === 'win32')('없던 파일이 링크로 생겨도, 부모 폴더가 링크로 바뀌어도 거부한다', async () => {
        const f = path.join(usb, 'later.json')
        await guard.grantSaveTarget(SENDER, f)
        fs.symlinkSync(path.join(secret, 'victim.txt'), f)
        expect(await ok(f, W())).toBe(false)
        const dir = path.join(usb, 'sub'); fs.mkdirSync(dir)
        const g = path.join(dir, 'x.json')
        await guard.grantSaveTarget(SENDER, g)
        fs.rmSync(dir, { recursive: true }); fs.symlinkSync(secret, dir)
        expect(await ok(g, W())).toBe(false)
    })
})

describe('settings.json 보호', () => {
    it('렌더러 쓰기로는 덮을 수 없고 읽기는 된다', async () => {
        expect(await ok(settingsPath, W())).toBe(false)
        expect(await ok(settingsPath)).toBe(true)
    })
    it.skipIf(process.platform === 'win32')('링크·경로 표기를 바꿔도 같은 파일이면 거부한다', async () => {
        const link = path.join(userData, 'alias.json'); fs.symlinkSync(settingsPath, link)
        expect(await ok(link, W())).toBe(false)
        expect(await ok(path.join(userData, '.', 'settings.json'), W())).toBe(false)
    })
    it('settings.json 이 없을 때 새로 만드는 것도 거부한다', async () => {
        fs.rmSync(settingsPath)
        expect(await ok(settingsPath, W())).toBe(false)
    })
    it('허용 밖 폴더는 계속 거부한다', async () => {
        expect(await ok(path.join(secret, 'x.json'), W())).toBe(false)
    })
})
