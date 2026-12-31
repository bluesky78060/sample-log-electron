// 자동 업데이트 설정 (SAMPL-1-231 #17)
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8')

describe('latest.yml 해시', () => {
    // electron-updater 6.8.9: DownloadedUpdateHelper.hashFile 이 base64 로 계산해 yml 값과 비교한다
    const wf = read('.github/workflows/build.yml')
    it('sha512 를 base64 로 적는다 (hex 소문자 금지)', () => {
        expect(wf).toContain('[Convert]::ToBase64String($sha.ComputeHash($stream))')
        expect(wf).not.toMatch(/Get-FileHash[^\n]*\.Hash\.ToLower\(\)/)
    })
})

describe('업데이트 캐시 폴더 이름', () => {
    it('sample-log-soil 의 sample-log-updater 와 겹치지 않고 두 설정 파일이 같다', () => {
        for (const p of ['app-update.yml', 'src/app-update.yml']) {
            const name = read(p).match(/^updaterCacheDirName:\s*(\S+)/m)[1]
            expect(name).toBe('sample-log-electron-updater')
            expect(name).not.toBe('sample-log-updater')
        }
    })
})
