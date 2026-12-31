// 지운 죽은 코드가 되살아나거나, 지우다가 참조가 끊기지 않았는지 (SAMPL-1-231 #18)
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const exists = (p) => fs.existsSync(path.join(root, p))

describe('삭제한 파일', () => {
    it.each([
        'label-print/index.html', // 루트 사본 — 실제 앱은 src/label-print
        'src/shared/form-validator.js',
        'src/shared/auth-file.js', // IPC·설정 화면은 window.electronAPI.*AuthFile 을 직접 쓴다
        'src/shared/path-security.js',
        'scripts/convert-excel.js',
        'scripts/migrate-console-logs.js'
    ])('%s 는 없다', (p) => expect(exists(p)).toBe(false))
    it('실제 라벨 인쇄 페이지는 남아 있다', () => expect(exists('src/label-print/index.html')).toBe(true))
})

describe('엔트리 import 무결성', () => {
    const entries = fs.readdirSync(path.join(root, 'src'), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .flatMap((d) => fs.readdirSync(path.join(root, 'src', d.name)).filter((f) => f.endsWith('-entry.js')).map((f) => `src/${d.name}/${f}`))
    it('엔트리 파일이 있다', () => expect(entries.length).toBeGreaterThan(3))
    it.each(entries)('%s 의 상대 import 대상이 모두 존재한다', (entry) => {
        const text = fs.readFileSync(path.join(root, entry), 'utf8')
        const targets = [...text.matchAll(/^import\s+['"](\.[^'"]+)['"]/gm)].map((m) => m[1])
        // network-config.js 는 gitignore 대상(빌드 전에 example 을 복사한다)
        for (const t of targets.filter((x) => !x.endsWith('network-config.js'))) expect(exists(path.join(path.dirname(entry), t)), `${entry} → ${t}`).toBe(true)
    })
})
