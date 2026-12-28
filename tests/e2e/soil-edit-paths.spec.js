// @ts-check
const { test, expect } = require('@playwright/test')

/**
 * SAMPL-1-205: 수정 중 편집 내용이 어긋나는 경로 (soil 쪽 PR #13 에서 고친 3건의 electron 대응).
 * 합성 자료만 쓴다.
 */
const YEAR = new Date().getFullYear()

const mk = (o) => Object.assign({
    date: `${YEAR}-03-01`, name: '합성농가', phoneNumber: '010-0000-0000',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접', note: '',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), isComplete: false,
    parcels: [], cropsDisplay: '고추', area: '1000', subCategory: '밭', purpose: '무농약',
}, o)

const group = (gid, base, n) => Array.from({ length: n }, (_, i) => mk({
    id: `${gid}-${i + 1}`, groupId: gid, receptionNumber: String(base + i),
    parcelIndex: i + 1, totalParcels: n, lotAddress: `내성리 ${100 + i}`,
    parcels: [{ id: `${gid}-p${i}`, lotAddress: `내성리 ${100 + i}`, isMountain: false, subLots: [],
        crops: [{ name: '고추', area: '1000' }], category: '밭', purpose: '무농약', note: '' }],
}))

async function seed(page, logs, otherYearLogs) {
    page.on('dialog', d => d.accept())
    await page.goto('/soil/')
    await page.evaluate(() => localStorage.clear())
    await page.evaluate(({ y, logs, other }) => {
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs))
        if (other) localStorage.setItem(`soilSampleLogs_${y - 1}`, JSON.stringify(other))
    }, { y: YEAR, logs, other: otherYearLogs })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
}

const stored = (page, y = YEAR) => page.evaluate((y) =>
    JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), y)

async function openGroupEdit(page, n) {
    await page.locator('#logTableBody .btn-edit').first().click()
    await page.waitForSelector('.parcel-card', { state: 'visible' })
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => window.soilManager.editingGroupIds.length)).toBe(n)
}

test.describe('토양 수정 중 어긋남 (SAMPL-1-205)', () => {
    test('① 그룹 수정 중 연도 전환 — 수정이 취소되고 새 연도에 저장되지 않는다', async ({ page }) => {
        await seed(page, group('g1', 501, 3), group('old', 301, 1))
        await openGroupEdit(page, 3)
        await page.selectOption('#yearSelect', String(YEAR - 1))
        await page.waitForTimeout(500)
        const st = await page.evaluate(() => ({ e: window.soilManager.isEditing(), y: window.soilManager.selectedYear }))
        expect(st.y).toBe(String(YEAR - 1))
        expect(st.e).toBe(false)
        await page.evaluate(() => window.soilManager.form.requestSubmit())
        await page.waitForTimeout(500)
        const prev = await stored(page, YEAR - 1)
        expect(prev.some(r => r.groupId === 'g1')).toBe(false)
    })

    for (const how of ['deleteSample', 'deleteGroup', 'bulk']) {
        test(`② 그룹 수정 중 구성원 삭제(${how}) — 저장해도 되살아나지 않는다`, async ({ page }) => {
            await seed(page, group('g1', 501, 3).concat(group('g2', 601, 2)))
            await openGroupEdit(page, 3)
            if (how === 'deleteSample') {
                await page.evaluate(() => window.soilManager.deleteSample('g1-2', '502'))
            } else if (how === 'deleteGroup') {
                await page.evaluate(() => window.soilManager.deleteGroup('g1', '501'))
            } else {
                await page.evaluate(() => {
                    const cb = /** @type {HTMLInputElement|null} */ (document.querySelector('#logTableBody .row-checkbox[data-id="g1-2"]'))
                    if (cb) cb.checked = true
                })
                await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('btnBulkDelete')).click())
            }
            await page.waitForTimeout(400)
            const editing = await page.evaluate(() => window.soilManager.isEditing())
            await page.evaluate(() => window.soilManager.form.requestSubmit())
            await page.waitForTimeout(800)
            const after = await stored(page)
            const g1 = after.filter(r => r.groupId === 'g1').length
            console.log(`[${how}] 삭제 뒤 수정모드 유지=${editing}, 저장 뒤 g1 레코드=${g1}`)
            expect(editing).toBe(false)
            expect(g1).toBe(how === 'deleteGroup' ? 0 : 2)
        })
    }

    for (const mode of ['replace']) {
        test(`③ 수정 중 JSON 가져오기(${mode}) — 가져온 기록이 옛 폼에 덮어써지지 않는다`, async ({ page }) => {
            await seed(page, group('g1', 501, 1).concat(group('g2', 601, 1)))
            page.removeAllListeners('dialog')
            page.on('dialog', d => d.dismiss())
            await page.locator('#logTableBody .btn-edit').first().click()
            await page.waitForSelector('.parcel-card', { state: 'visible' })
            await page.waitForTimeout(200)
            const editedId = await page.evaluate(() => window.soilManager.editingId || window.soilManager.editingGroupIds[0])
            await page.fill('#name', '폼에서고친이름')
            const imported = group('g1', 501, 1).map(r => ({ ...r, name: '가져온이름' }))
            await page.setInputFiles('#loadJsonInput', {
                name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)),
            })
            await page.waitForTimeout(600)
            const editing = await page.evaluate(() => window.soilManager.isEditing())
            await page.evaluate(() => window.soilManager.form.requestSubmit())
            await page.waitForTimeout(800)
            const after = await stored(page)
            const rec = after.find(r => String(r.id) === String(editedId))
            console.log(`[${mode}] 가져오기 뒤 수정모드 유지=${editing}, 저장 뒤 이름=${rec && rec.name}`)
            expect(editing).toBe(false)
            // 옛 폼 값이 가져온 기록을 덮지 않는다
            expect(rec && rec.name).toBe('가져온이름')
        })
    }

    // 병합은 기존 레코드를 그대로 두고 새 ID 만 붙인다 — 고치던 기록과 무관하면 입력을 지키고, 그룹에 붙으면 취소한다
    async function mergeWhileEditing(page, kind) {
        await seed(page, group('g1', 501, 2).concat(group('g2', 601, 1)))
        await page.locator('#logTableBody .btn-edit').first().click()
        await page.waitForSelector('.parcel-card', { state: 'visible' })
        await page.waitForTimeout(200)
        await page.fill('#name', '폼에서고친이름')
        const imported = kind === 'unrelated'
            ? group('g3', 701, 1)
            : [mk({ id: 'g1-9', groupId: 'g1', receptionNumber: '509', parcelIndex: 3, totalParcels: 3, lotAddress: '내성리 900',
                parcels: [{ id: 'g1-p9', lotAddress: '내성리 900', isMountain: false, subLots: [], crops: [{ name: '고추', area: '1' }], category: '밭', purpose: '무농약', note: '' }] })]
        await page.setInputFiles('#loadJsonInput', {
            name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)),
        })
        await page.waitForTimeout(600)
        const editing = await page.evaluate(() => window.soilManager.isEditing())
        const nameInForm = await page.inputValue('#name')
        const toast = await page.locator('#toastContainer').innerText()
        await page.evaluate(() => window.soilManager.form.requestSubmit())
        await page.waitForTimeout(900)
        return { editing, nameInForm, toast, after: await stored(page) }
    }

    test('③-b 무관한 기록만 병합 — 입력이 유지되고, 저장해도 가져온 기록이 남는다', async ({ page }) => {
        const r = await mergeWhileEditing(page, 'unrelated')
        expect(r.editing).toBe(true)
        expect(r.nameInForm).toBe('폼에서고친이름')
        expect(r.toast).not.toContain('수정을 취소')
        expect(r.after.filter(x => x.groupId === 'g1').every(x => x.name === '폼에서고친이름')).toBe(true)
        expect(r.after.some(x => x.groupId === 'g3')).toBe(true)   // 가져온 기록 보존
        expect(r.after.some(x => x.groupId === 'g2')).toBe(true)
    })

    test('③-c 고치던 그룹에 붙는 기록을 병합 — 수정을 취소하고 알린다, 가져온 기록은 삼켜지지 않는다', async ({ page }) => {
        const r = await mergeWhileEditing(page, 'same-group')
        expect(r.editing).toBe(false)
        expect(r.toast).toContain('수정을 취소')
        expect(r.after.some(x => x.id === 'g1-9')).toBe(true)
    })

    // 삭제 뒤 「삭제된 번호를 입력란에」 채우는 편의가 수정 중인 접수번호를 덮어 저장 값이 바뀌던 것
    for (const how of ['deleteSample', 'deleteGroup']) {
        test(`④ 수정 중 무관한 접수 삭제(${how}) — 수정 중인 접수번호가 유지되고 저장된다`, async ({ page }) => {
            await seed(page, group('g1', 501, 3).concat(group('g2', 700, 1)))
            await page.locator('#logTableBody .btn-edit').first().click()
            await page.waitForSelector('.parcel-card', { state: 'visible' })
            await page.waitForTimeout(200)
            const editedGid = await page.evaluate(() => window.soilManager.editingGroupIds[0])
            const gid = editedGid.startsWith('g1') ? 'g1' : 'g2'
            const otherGid = gid === 'g1' ? 'g2' : 'g1'
            const before = await page.inputValue('#receptionNumber')
            await page.evaluate(([how, other]) => how === 'deleteSample'
                ? window.soilManager.deleteSample(`${other}-1`, other === 'g2' ? '700' : '501')
                : window.soilManager.deleteGroup(other, other === 'g2' ? '700' : '501'), [how, otherGid])
            await page.waitForTimeout(400)
            expect(await page.inputValue('#receptionNumber')).toBe(before)
            expect(await page.evaluate(() => window.soilManager.isEditing())).toBe(true)
            await page.evaluate(() => window.soilManager.form.requestSubmit())
            await page.waitForTimeout(900)
            const nums = (await stored(page)).filter(r => r.groupId === gid).map(r => r.receptionNumber).sort()
            expect(nums).toEqual(gid === 'g1' ? ['501', '502', '503'] : ['700'])
        })
    }

    test('④-b 새 접수 모드에서는 삭제한 번호가 입력란에 채워진다 (기존 동작 유지)', async ({ page }) => {
        await seed(page, group('g1', 501, 1).concat(group('g2', 700, 1)))
        await page.evaluate(() => window.soilManager.deleteSample('g2-1', '700'))
        await page.waitForTimeout(300)
        expect(await page.evaluate(() => /** @type {HTMLInputElement} */ (document.getElementById('receptionNumber')).value)).toBe('700')
    })

    // 숫자 1 과 문자열 "1" 은 클라우드에서 같은 문서다 — 내용이 다르면 묻고(여기선 확인), 지금 접수를 둔다 (SAMPL-1-217)
    test('③-d 병합으로 같은 id(자료형만 다름)·다른 내용이 들어오면 지금 접수를 두고, 수정은 그대로 저장된다', async ({ page }) => {
        await seed(page, [
            mk({ id: 1, groupId: 'ga', receptionNumber: '501', lotAddress: '내성리 1',
                parcels: [{ id: 'pa', lotAddress: '내성리 1', isMountain: false, subLots: [], crops: [{ name: '고추', area: '1' }], category: '밭', purpose: '무농약', note: '' }] }),
        ])
        await page.locator('#logTableBody .btn-edit').first().click()
        await page.waitForSelector('.parcel-card', { state: 'visible' })
        await page.waitForTimeout(200)
        await page.fill('#name', '폼에서고친이름')
        const imported = [mk({ id: '1', groupId: 'gz', receptionNumber: '901', name: '가져온이름', lotAddress: '내성리 9',
            parcels: [{ id: 'pz', lotAddress: '내성리 9', isMountain: false, subLots: [], crops: [{ name: '고추', area: '1' }], category: '밭', purpose: '무농약', note: '' }] })]
        await page.setInputFiles('#loadJsonInput', {
            name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)),
        })
        await page.waitForTimeout(600)
        expect(await page.evaluate(() => window.soilManager.isEditing())).toBe(true)
        await page.evaluate(() => window.soilManager.form.requestSubmit())
        await page.waitForTimeout(800)
        const after = await stored(page)
        expect(after.filter(x => String(x.id) === '1')).toHaveLength(1)   // 같은 문서 경로의 두 행이 생기지 않는다
        expect(after.find(x => x.groupId === 'gz')).toBeUndefined()
        expect(after.find(x => String(x.id) === '1')?.name).toBe('폼에서고친이름')
    })

    // 대장 안에서 같은 ID·다른 내용으로 겹친 사본은 읽을 때 새 ID 로 갈린다 — 묶음(groupId)까지 갈라야
    // 원본 그룹 수정에 사본이 끼어 비고만 고쳐도 서로의 성명·접수번호를 덮지 않는다 (SAMPL-1-217)
    test('③-e 같은 ID 로 겹친 사본은 원본 그룹에서 빠진다 — 원본 그룹 비고만 고쳐 저장해도 원본·사본이 그대로다', async ({ page }) => {
        const g = group('g1', 501, 2)
        const copy = { ...g[0], name: '사본농가', receptionNumber: '901' }
        await seed(page, [...g, copy])
        const ids = await page.evaluate(() => window.soilManager.sampleLogs.map(l => [l.id, l.groupId]))
        const split = ids.find(([id]) => id !== 'g1-1' && id !== 'g1-2')
        expect(split?.[1]).not.toBe('g1')
        await page.evaluate(() => window.soilManager.editSample('g1-1'))
        await page.waitForSelector('.parcel-card', { state: 'visible' })
        await page.waitForTimeout(200)
        expect(await page.evaluate(() => window.soilManager.editingGroupIds.length)).toBe(2)
        await page.fill('#note', '비고만 고침')
        await page.evaluate(() => window.soilManager.form.requestSubmit())
        await page.waitForTimeout(800)
        const after = await stored(page)
        expect(after.filter(r => r.groupId === 'g1').map(r => [r.name, r.receptionNumber, r.note]).sort())
            .toEqual([['합성농가', '501', '비고만 고침'], ['합성농가', '502', '비고만 고침']])
        expect(after.filter(r => r.name === '사본농가').map(r => [r.receptionNumber, r.note])).toEqual([['901', '']])
    })

    test('⑤ 「초기화」 뒤에는 수정 모드와 「수정 완료」 버튼이 남지 않는다', async ({ page }) => {
        await seed(page, group('g1', 501, 2))
        await openGroupEdit(page, 2)
        await page.click('#navResetBtn')
        await page.waitForTimeout(400)
        const st = await page.evaluate(() => ({
            editing: window.soilManager.isEditing(),
            cls: /** @type {HTMLElement} */ (document.getElementById('navSubmitBtn')).className,
            name: /** @type {HTMLInputElement} */ (document.getElementById('name')).value,
        }))
        expect(st.name).toBe('')
        expect(st.editing).toBe(false)
        expect(st.cls).not.toContain('btn-edit-mode')
    })
})
