// 설치본에 실리는 dependencies 는 main 프로세스가 require 하는 것만 (SAMPL-1-231 #19)
// 나머지(firebase 등)는 Vite 가 docs/ 로 번들하므로 devDependencies 에 둔다
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'))

describe('package.json dependencies', () => {
    it('main 프로세스 런타임 의존성만 dependencies 에 있다', () => {
        expect(Object.keys(pkg.dependencies).sort()).toEqual(['electron-squirrel-startup', 'electron-updater'])
    })
    it.each(['dexie', 'dompurify', 'firebase', 'jszip', 'xlsx-js-style'])('%s 는 번들되므로 devDependencies', (name) => {
        expect(pkg.devDependencies[name]).toBeDefined()
        expect(pkg.dependencies[name]).toBeUndefined()
    })
})
