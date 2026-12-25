import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
// 이 저장소는 xlsx 대신 xlsx-js-style을 쓴다(스타일 보존).
import * as XLSX from 'xlsx-js-style'
import JSZipModule from 'jszip'

// 흙토람 토양 일괄입력 서식(2026-12-17, 64열 A~BL) 계약 (SAMPL-1-145 → SAMPL-1-196)
//
// 사용자가 흙토람에서 내려받은 실물 서식을 fixture로 커밋했다. 우리 산출물이 실물과
// 어긋나면 사용자가 받은 파일을 흙토람에 그대로 올릴 수 없다.
//
// ⚠️ 눈으로 훑어 "N가지 차이"를 세는 방식은 두 번 연속 놓쳤다. 개수가 아니라 **문자열·위치 전문**을 대조한다.
// ⚠️ 기대값을 손으로 옮겨 적지 않는다. fixture에서 유도한다 —
//    하드코딩하면 구현과 테스트가 같은 오해를 공유해 통과해버린다.
// 기대값이 실물이 아닌 곳은 결정이다: 예시행 문장 제외, 개인정보 열 비움, 동의값(SAMPL-1-196 소유자 결정).

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8')
const SRC = read('src/heuktoram/heuktoram-script.js')
const FIXTURE = 'tests/fixtures/heuktoram-soil-form.xlsx'
const SHEET = '검정정보일괄입력'
const COLS = 64

// 클래스를 소스에서 꺼낸다(DOMContentLoaded 생성자는 init이 DOM을 요구). 생성자 없이 실제 메서드를 쓴다
const Manager = new Function(`${SRC}\nreturn HeuktoramManager;`)()   // eslint-disable-line no-new-func

let ws
beforeAll(() => {
    ws = XLSX.read(readFileSync(resolve(process.cwd(), FIXTURE)), { type: 'buffer', cellStyles: true }).Sheets[SHEET]
    expect(ws, `fixture에 ${SHEET} 시트가 없다`).toBeTruthy()
    expect(ws['!ref'], '실물은 A~BL 64열이다').toBe('A1:BL6')
})

const col = (c) => XLSX.utils.encode_col(c)
const idx = (letters) => XLSX.utils.decode_col(letters)

/**
 * 실물은 줄바꿈이 CRLF, 우리는 LF다. Excel은 둘 다 같은 줄바꿈으로 렌더하므로 비교 전에 맞춘다.
 * ⚠️ xlsx-js-style은 xlsx와 달리 CR을 보존한다.
 */
const lf = (v) => String(v).replace(/\r\n/g, '\n')
const val = (sheet, addr) => (sheet[addr] && sheet[addr].v != null ? lf(sheet[addr].v) : '')
const real = (addr) => val(ws, addr)

/** 실물 안내문에서 예시행 문장을 뺀 것 = 우리 기대값 */
function expectedGuide() {
    const EXAMPLE = '5번 행의 예시내용을 삭제 후, 양식 변경없이 5행부터 작성하시기 바라며, 원활한'
    const text = lf(ws['A2'].v)
    expect(text, '실물 문장이 바뀌었다 — 제외 규칙을 다시 정해야 한다').toContain(EXAMPLE)
    return text.replace(EXAMPLE, '원활한')
}

/**
 * 소스의 객체 리터럴을 실제 객체로 평가한다.
 * ⚠️ 게으른 정규식은 중첩 괄호(border: { ... })에서 끊긴다 — 괄호 균형으로 잡는다.
 */
function objectLiteral(decl, after = 0) {
    const at = SRC.indexOf(`${decl} = {`, after)
    expect(at, `${decl} 리터럴을 찾지 못했다`).toBeGreaterThan(-1)
    let i = SRC.indexOf('{', at), depth = 0, end = -1
    for (let k = i; k < SRC.length; k++) {
        if (SRC[k] === '{') depth++
        else if (SRC[k] === '}' && --depth === 0) { end = k + 1; break }
    }
    expect(end, `${decl}의 닫는 괄호를 찾지 못했다`).toBeGreaterThan(-1)
    return new Function(`return ${SRC.slice(i, end)}`)()
}

/** 흙토람 내보내기의 dataStyle (⚠️ `const dataStyle`이 파일에 둘 있어 메서드 정의를 앵커로 쓴다) */
function soilDataStyle() {
    const at = SRC.indexOf('applyHeaderStyles(ws, wsData) {')
    expect(at, 'applyHeaderStyles 정의를 찾지 못했다').toBeGreaterThan(-1)
    return objectLiteral('const dataStyle', at)
}

// 개인정보 없는 합성 시료. 이름·전화·주소·번호 필드를 일부러 채운다 — 출력에 새면 안 된다.
const PERSONAL = {
    name: '합성농가', phoneNumber: '010-0000-0000', address: '가상시 가상구 가상로 1',
    addressRoad: '가상시 가상구 가상로 1', addressDetail: '101호', businessRegNo: '0000000000',
    birthDate: '19000101', corpNumber: '0000000000000',
}
const soilLog = (over = {}) => ({
    id: 'log-1', receptionNumber: '321', date: '2027-01-05', ...PERSONAL,
    subCategory: '논', landClass1: '논', purpose: '일반',
    parcels: [{ id: 'p1', lotAddress: '경상북도 봉화군 봉화읍 내성리 100', isMountain: false,
        subLots: [{ lotAddress: '경상북도 봉화군 봉화읍 내성리 100-1', crops: [{ name: '콩', area: '50' }] }],
        crops: [{ name: '벼', area: '1000', code: '' }], category: '논', purpose: '일반', note: '' }],
    createdAt: '2027-01-05T01:00:00.000Z', ...over
})
// 분석값이 전부 달라야 열이 하나 밀렸을 때 잡힌다
const RESULT = { testDate: '2027-01-20', clay: 'c1', pH: 'p2', organicMatter: 'o3', availableP: 'a4',
    exK: 'k5', exCa: 'ca6', exMg: 'mg7', silica: 's8', ec: 'e9', limeReq: 'l10', NO3N: 'n11', cec: 'cec12', NH4N: 'nh13' }
// 실물 헤더 → 우리 결과 필드. 헤더 텍스트는 fixture에서 읽으므로 열 위치는 실물이 정한다
const RESULT_BY_HEADER = { '점토함량': 'clay', ' pH': 'pH', ' 유기물': 'organicMatter', '유효인산': 'availableP',
    '교환성 칼륨': 'exK', '교환성 칼슘': 'exCa', '교환성\n마그네슘': 'exMg', '유효규산': 'silica',
    '전기전도도': 'ec', '석회소요량': 'limeReq', '질산태질소': 'NO3N', '양이온\n치환용량': 'cec', '암모니아태\n질소': 'NH4N' }

function manager(log) {
    const m = Object.create(Manager.prototype)
    Object.assign(m, { selectedYear: '2027', testResults: {}, selectedKeys: new Set(),
        preSelectedLogIds: null, collectYearInput: { value: '2027' }, sampleLogs: [log] })
    m.buildFlatRows()
    for (const r of m.flatRows) m.testResults[r.key] = { ...RESULT }
    return m
}
/** 실제 buildWorksheetData → aoa_to_sheet */
const sheetOf = (log) => { const m = manager(log); return XLSX.utils.aoa_to_sheet(m.buildWorksheetData(m.flatRows)) }

/** 실제 exportToHeuktoram을 끝까지 돌려 다운로드될 바이트를 잡는다 */
async function exportBytes(log) {
    const m = manager(log)
    let captured = null
    m.downloadBuffer = (buf, name) => { captured = { buf, name } }
    await m.exportToHeuktoram()
    expect(captured, '내보내기가 다운로드까지 가지 않았다(오류 토스트로 끝났나)').toBeTruthy()
    return captured.buf
}

let saved
beforeAll(async () => {
    await import('../../src/shared/sanitize.js')
    await import('../../src/shared/address-parser.js')
    await import('../../src/soil/sample-bundle.js')   // buildFlatRows가 묶음 색인을 만든다 (SAMPL-1-200)
    await import('../../src/soil/sublot-identity.js') // 하위필지 행 번호 (SAMPL-1-203, 페이지도 흙토람 스크립트보다 먼저 싣는다)
    saved = { XLSX: globalThis.XLSX, s: globalThis.sanitizeExcelAoa, z: window.JSZip, t: window.showToast }
    globalThis.XLSX = XLSX
    globalThis.sanitizeExcelAoa = window.sanitizeExcelAoa
    window.JSZip = JSZipModule
    window.showToast = () => {}
})
afterAll(() => {
    globalThis.XLSX = saved.XLSX; globalThis.sanitizeExcelAoa = saved.s
    window.JSZip = saved.z; window.showToast = saved.t
})

describe('흙토람 토양 서식 — 실물 대조 (2026-12-17 64열)', () => {
    it('1. A1 제목이 실물과 같다', () => {
        expect(sheetOf(soilLog()).A1.v).toBe(real('A1'))
    })

    // 🚨 실물을 그대로 복사하면 안 되는 유일한 문장
    it('2. 안내문이 실물과 같다 — 예시행 문장만 뺀다', () => {
        // 우리 파일은 **5행부터 사용자의 실제 시료**다. "5번 행의 예시내용을 삭제"를 두면
        // 안내를 따른 사용자가 자기 첫 시료를 지운다.
        const guide = sheetOf(soilLog()).A2.v
        expect(guide).toBe(expectedGuide())
        expect(guide.split('\n')).toHaveLength(25)
        expect(guide, '예시행 안내가 남으면 사용자가 자기 데이터를 지운다').not.toContain('5번 행')
        expect(guide).toContain('1회당 300건 이하')
    })

    it('3. 3·4행 헤더 64열이 실물과 전부 일치한다', () => {
        const ours = sheetOf(soilLog())
        const diffs = []
        for (const row of [3, 4]) {
            for (let c = 0; c < COLS; c++) {
                const o = val(ours, col(c) + row)
                if (real(col(c) + row) !== o) diffs.push(`${row}행 ${col(c)}: 실물=${JSON.stringify(real(col(c) + row))} 우리=${JSON.stringify(o)}`)
            }
        }
        expect(diffs, diffs.join(' | ')).toEqual([])
        expect(ours['!ref'], '열이 64개를 넘으면 흙토람 양식이 아니다').toBe('A1:BL6')
    })

    it('4. 필수 항목 * 표시가 12건이다', () => {
        const ours = sheetOf(soilLog())
        const starred = Array.from({ length: COLS }, (_, c) => ours[col(c) + '3']?.v || '').filter(v => v.includes('*'))
        expect(starred).toHaveLength(12)
    })

    it('5. 흙토람 시트명이 실물과 같다', () => {
        expect(SRC).toContain(`book_append_sheet(wb, ws, '${SHEET}')`)
    })

    // 🚨 과잉 치환 방어 — 공익직불제는 완전히 다른 서식이다
    it('6. 공익직불제 시트명은 그대로다', () => {
        expect(SRC, '공익직불제까지 바꾸면 그 기능이 깨진다').toContain("book_append_sheet(wb, ws, '일괄등록양식')")
    })

    it('7. 데이터 검증이 실물과 같은 F·G·AG 열에, 실물 범례와 같은 목록으로 걸린다', async () => {
        const sheetXml = await (await JSZipModule.loadAsync(readFileSync(resolve(process.cwd(), FIXTURE))))
            .file('xl/worksheets/sheet1.xml').async('string')
        const realCols = [...sheetXml.matchAll(/<dataValidation [^>]*sqref="([A-Z]+)\d+:/g)].map(m => m[1]).sort()
        const dv = manager(soilLog()).buildDataValidations(3)
        const cols = dv.map(v => v.sqref.match(/^([A-Z]+)/)[1]).sort()
        expect(cols).toEqual(realCols)
        expect(cols).toEqual(['AG', 'F', 'G'])
        // U는 이제 경작자 주소(시도)다 — 걸리면 showErrorMessage 때문에 시도를 못 넣는다
        expect(cols).not.toContain('U')
        const byCol = Object.fromEntries(dv.map(v => [v.sqref.match(/^([A-Z]+)/)[1], v.options]))
        expect(byCol.F).toEqual(['BG3', 'BH3', 'BI3', 'BJ3'].map(real))
        expect(byCol.G).toEqual(['BK3', 'BL3'].map(real))
        expect(byCol.AG.join(','), '실물 AG 인라인 목록').toBe(sheetXml.match(/sqref="AG[^"]*"><formula1>"([^"]*)"/)[1])
    })

    it('8. 검증 범위가 열 전체다', () => {
        const dv = manager(soilLog()).buildDataValidations(3)
        for (const v of dv) expect(+v.sqref.split(':')[1].replace(/[A-Z]/g, ''), v.sqref).toBe(1048576)
        expect(manager(soilLog()).buildDataValidations(0)).toEqual([])
    })

    it('9. 병합이 실물 35개와 같다', () => {
        const sheet = {}
        manager(soilLog()).applyHeaderMerges(sheet)
        const norm = (ms) => ms.map(m => XLSX.utils.encode_range(m)).sort()
        expect(norm(sheet['!merges'])).toEqual(norm(ws['!merges']))
        expect(sheet['!merges']).toHaveLength(35)
    })

    it('10. 숨김이 실물과 같은 BF~BL에만 걸리고 데이터 열은 보인다', () => {
        const widths = manager(soilLog()).getColumnWidths()
        expect(widths).toHaveLength(COLS)
        const hidden = (cols) => cols.map((c, i) => (c && c.hidden ? i : null)).filter(i => i !== null)
        expect(hidden(widths)).toEqual(hidden(ws['!cols']))
        expect(hidden(widths)).toEqual([57, 58, 59, 60, 61, 62, 63])
    })

    it('11. 데이터 셀이 텍스트 서식이다', () => {
        // 없으면 사용자가 날짜 칸을 고칠 때 Excel이 일련번호로 바꾼다. 실물 데이터 셀도 '@'다.
        expect(ws.A5.z).toBe('@')
        expect(soilDataStyle().numFmt).toBe('@')
    })

    it('12. 안내문이 굵은 빨강이다', () => {
        const a2 = objectLiteral('cellA2.s')
        expect(a2.font.bold).toBe(true)
        expect(a2.font.color.rgb).toBe('FFFF0000')
        expect(a2.border.bottom.style).toBe('thin')
    })

    it('13. 추출한 스타일 객체가 올바른 OOXML로 직렬화된다', async () => {
        const sheet = XLSX.utils.aoa_to_sheet([['guide'], ['data']])
        sheet.A1.s = objectLiteral('cellA2.s')
        sheet.A2.s = soilDataStyle()
        const wb = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(wb, sheet, 'T')
        const zip = await JSZipModule.loadAsync(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
        const styles = await zip.file('xl/styles.xml').async('string')
        expect(styles, 'numFmt @ → numFmtId 49').toContain('numFmtId="49"')
        expect(styles).toContain('applyNumberFormat="1"')
        expect(styles, '굵게').toContain('<b/>')
        expect(styles, '빨강').toContain('rgb="FFFF0000"')
        expect(styles, '아래 테두리').toContain('<bottom style="thin">')
    })
})

describe('흙토람 데이터 행 — 열 이동·개인정보·동의 (SAMPL-1-196)', () => {
    // 실물 헤더 위치로 데이터 칸을 찾는다 — 우리 헤더가 아니라 fixture가 기준이다
    const realCol = (row, text) => {
        for (let c = 0; c < COLS; c++) if (real(col(c) + row) === text) return c
        throw new Error(`실물 ${row}행에 ${JSON.stringify(text)}가 없다`)
    }
    const cell = (sheet, c, r = 5) => sheet[col(c) + r] ? sheet[col(c) + r].v : ''

    it('작물명·성토여부·분석값 13개가 실물 헤더 바로 아래에 들어간다 (구 T~AH → AF~AT)', () => {
        const s = sheetOf(soilLog())
        expect(realCol(3, ' *작물명 또는\n작물코드')).toBe(idx('AF'))
        expect(cell(s, realCol(3, ' *작물명 또는\n작물코드'))).toBe('벼')
        expect(cell(s, realCol(3, ' *작물명 또는\n작물코드'), 6), '하위필지 행').toBe('콩')
        expect(cell(s, realCol(3, '*성토여부'))).toBe('미해당')
        for (const [header, field] of Object.entries(RESULT_BY_HEADER)) {
            expect(cell(s, realCol(3, header)), header).toBe(RESULT[field])
        }
        expect(realCol(3, '암모니아태\n질소')).toBe(idx('AT'))
    })

    it('A~S(0~18)는 구 양식과 같은 자리·같은 값이다', () => {
        const s = sheetOf(soilLog())
        expect([0, 1, 2, 3, 5, 7, 8, 9, 10, 11, 13, 17, 18].map(c => cell(s, c))).toEqual(
            ['필지', '2027', '2027-01-05', '논', '일반적인토양검정-0', '321', '경상북도', '봉화군', '봉화읍', '내성리', '100', '1000', '2027-01-20'])
    })

    it('경작자명(T)·주소(U~AB)·휴대전화(AU)는 접수값으로 채우고, 조회용 AC~AE(생년월일·법인번호)는 비운다', () => {
        const s = sheetOf(soilLog())
        expect(realCol(4, '경작자명'), '경작자명은 3행 T, 조회용 AC 두 곳이다').toBe(idx('AC'))
        expect(cell(s, idx('T'))).toBe('합성농가')
        // '가상시 가상구 가상로 1' + addressDetail '101호'
        expect([...Array(8)].map((_, i) => cell(s, idx('U') + i))).toEqual(['', '가상시 가상구', '', '가상로', '1', '', '101호', ''])
        expect(cell(s, idx('AU'))).toBe('01000000000')
        for (const r of [5, 6]) {
            for (const c of [idx('AC'), idx('AD'), idx('AE')]) expect(cell(s, c, r), `${col(c)}${r}`).toBe('')
        }
        const text = JSON.stringify(Object.entries(s).filter(([a]) => !a.startsWith('!')).map(([, v]) => v.v))
        for (const k of ['businessRegNo', 'birthDate', 'corpNumber']) expect(text, `${k}가 출력에 샜다`).not.toContain(PERSONAL[k])
    })

    it('경작자 주소: 시도·읍면동·본번-부번·동호를 가르고, 못 가르면 도로명 칸에 둔다', () => {
        const at = (log) => { const s = sheetOf(log); return [...Array(8)].map((_, i) => cell(s, idx('U') + i)) }
        expect(at(soilLog({ addressRoad: '경상북도 봉화군 봉화읍 해현길 12-3', addressDetail: '2층' })))
            .toEqual(['경상북도', '봉화군', '봉화읍', '해현길', '12', '3', '2층', ''])
        expect(at(soilLog({ addressRoad: '서울특별시 강남구 테헤란로 123 (역삼동)', addressDetail: '' })))
            .toEqual(['서울특별시', '강남구', '', '테헤란로', '123', '', '', '역삼동'])
        // 괄호 참고항목은 AB, 상세는 AA — 둘이 섞이지 않는다
        expect(at(soilLog({ addressRoad: '서울특별시 강남구 테헤란로 123 (역삼동)', addressDetail: '상세 101호' })))
            .toEqual(['서울특별시', '강남구', '', '테헤란로', '123', '', '상세 101호', '역삼동'])
        expect(at(soilLog({ addressRoad: '서울특별시 강남구 테헤란로 123 (역삼동, 래미안아파트), 101동', addressDetail: '1203호' })))
            .toEqual(['서울특별시', '강남구', '', '테헤란로', '123', '', '101동 1203호', '역삼동, 래미안아파트'])
        // 숫자가 낀 도로명은 한 토큰이다 — 건물번호를 도로명 숫자로 오인하지 않는다
        expect(at(soilLog({ addressRoad: '서울특별시 강남구 테헤란로25길 10', addressDetail: '' })))
            .toEqual(['서울특별시', '강남구', '', '테헤란로25길', '10', '', '', ''])
        expect(at(soilLog({ addressRoad: '경상북도 봉화군 봉화읍 세종대로 175번길 5-2', addressDetail: '' })))
            .toEqual(['경상북도', '봉화군', '봉화읍', '세종대로 175번길', '5', '2', '', ''])
        // 단일 로·길, 괄호 없음
        expect(at(soilLog({ addressRoad: '경상북도 봉화군 봉화읍 해현길 7', addressDetail: '' })))
            .toEqual(['경상북도', '봉화군', '봉화읍', '해현길', '7', '', '', ''])
        expect(at(soilLog({ addressRoad: '봉화읍 내성리 100', addressDetail: '' })))
            .toEqual(['', '', '봉화읍', '내성리 100', '', '', '', ''])
        expect(at(soilLog({ addressRoad: '', address: '', addressDetail: '' }))).toEqual(Array(8).fill(''))
    })

    it('휴대전화는 선택 동의와 무관하게 AU에 들어가고, AW는 동의 값 그대로다', () => {
        for (const [consent, aw] of [['Y', 'Y'], ['N', 'N'], [undefined, 'N']]) {
            const s = sheetOf(soilLog({ heuktoramOptionalConsent: consent }))
            expect(cell(s, idx('AU')), String(consent)).toBe('01000000000')
            expect(cell(s, idx('AW')), String(consent)).toBe(aw)
            expect(cell(s, idx('T')), String(consent)).toBe('합성농가')
        }
    })

    it('접수에 경작자 정보가 없으면 해당 칸은 빈칸이다', () => {
        const s = sheetOf(soilLog({ name: '', phoneNumber: '', address: '', addressRoad: '', addressDetail: '' }))
        for (const c of [idx('T'), ...Array.from({ length: 8 }, (_, i) => idx('U') + i), idx('AU')]) expect(cell(s, c), col(c)).toBe('')
    })

    it('AY~BL 데이터 행은 비어 있다 (범례는 3행에만)', () => {
        const s = sheetOf(soilLog())
        for (let c = idx('AY'); c < COLS; c++) expect(cell(s, c), `${col(c)}5`).toBe('')
    })

    it('AV(흙토람 필수)·AX(제3자 필수)는 Y, AW(흙토람 선택)는 기본 N', () => {
        const s = sheetOf(soilLog())
        expect(realCol(4, '흙토람 제공 동의(필수)')).toBe(idx('AV'))
        expect(realCol(4, '흙토람 제공 동의(선택)')).toBe(idx('AW'))
        expect(realCol(4, '제3자 \n제공동의(필수)')).toBe(idx('AX'))
        for (const r of [5, 6]) {
            expect(cell(s, idx('AV'), r)).toBe('Y')
            expect(cell(s, idx('AW'), r)).toBe('N')
            expect(cell(s, idx('AX'), r)).toBe('Y')
        }
    })

    it("AW는 레코드의 heuktoramOptionalConsent가 정확히 'Y'일 때만 Y다", () => {
        expect(cell(sheetOf(soilLog({ heuktoramOptionalConsent: 'Y' })), idx('AW'))).toBe('Y')
        for (const v of ['N', 'y', '', true, 'YES', undefined]) {
            expect(cell(sheetOf(soilLog({ heuktoramOptionalConsent: v })), idx('AW')), String(v)).toBe('N')
        }
    })
})

describe('흙토람 AU(신청인 휴대전화) — 010 11자리일 때만, 동의와 무관 (SAMPL-1-198)', () => {
    const cell = (sheet, c, r = 5) => sheet[col(c) + r] ? sheet[col(c) + r].v : ''
    const au = (consent, phoneNumber) => {
        const s = sheetOf(soilLog({ heuktoramOptionalConsent: consent, phoneNumber }))
        return [5, 6].map(r => cell(s, idx('AU'), r))   // 필지·하위필지 두 행 모두 같은 값
    }

    it('실물 4행 AU 헤더가 신청인 휴대전화다 (열 위치는 fixture가 정한다)', () => {
        expect(real('AU3') + real('AU4')).toContain('휴대전화')
    })

    it.each([
        ['Y', '010-1234-5678', '01012345678', '하이픈 제거'],
        ['Y', '01012345678', '01012345678', '숫자만'],
        ['Y', ' 010 1234 5678 ', '01012345678', '공백'],
        ['Y', '+82 10-1234-5678', '01012345678', '+82'],
        ['Y', '+821012345678', '01012345678', '+82 붙여 씀'],
        ['Y', '0082-10-1234-5678', '01012345678', '0082'],
        ['Y', '054-672-1234', '', '유선'],
        ['Y', '02-123-4567', '', '서울 유선'],
        ['Y', '010-123-4567', '', '010 10자리'],
        ['Y', '011-123-4567', '', '010 아닌 휴대전화 국번'],
        ['Y', '010-1234-56789', '', '12자리'],
        ['Y', '', '', '빈 번호'],
        ['Y', undefined, '', '번호 없음'],
        ['N', '010-1234-5678', '01012345678', '미동의여도 채운다'],
        [undefined, '010-1234-5678', '01012345678', '필드 없음(기존 레코드)'],
        ['y', '010-1234-5678', '01012345678', "소문자 'y'"],
        [true, '010-1234-5678', '01012345678', 'true'],
        ['YES', '010-1234-5678', '01012345678', "'YES'"],
    ])('동의 %s · %s → %j (%s)', (consent, phone, expected) => {
        expect(au(consent, phone)).toEqual([expected, expected])
    })

    it('정규화가 farmer-id.js normalizePhone과 어긋나지 않는다 (흙토람은 그 모듈을 싣지 않아 로컬 사본을 쓴다)', async () => {
        await import('../../src/shared/farmer-id.js')
        const mobile = new Function(`${SRC}\nreturn heuktoramMobile;`)()   // eslint-disable-line no-new-func
        const inputs = ['010-1234-5678', '+82 10-1234-5678', '+82-010-1234-5678', '0082 10 1234 5678', '０１０－１２３４－５６７８',
            '82-10-1234-5678', '054-672-1234', '010-123-4567', '', '+82', '0082', 1012345678, null, undefined, {}]
        for (const v of inputs) {
            const n = window.FarmerId.normalizePhone(v)
            expect(mobile(v), JSON.stringify(v)).toBe(/^010\d{8}$/.test(n) ? n : '')
        }
    })

    it('AU는 문자열이라 앞자리 0이 남는다', () => {
        const s = sheetOf(soilLog({ heuktoramOptionalConsent: 'Y', phoneNumber: '010-1234-5678' }))
        expect(s[col(idx('AU')) + 5].t).toBe('s')
    })
})

describe('흙토람 내보내기 — 선택 동의 점검 (SAMPL-1-198)', () => {
    // 같은 접수번호 321을 작물 분할(321, 321-1)로 가진 두 레코드
    const pair = (a, b, phone = '010-1234-5678') => [
        soilLog({ id: 'a', receptionNumber: '321', heuktoramOptionalConsent: a, phoneNumber: phone }),
        soilLog({ id: 'b', receptionNumber: '321-1', heuktoramOptionalConsent: b, phoneNumber: phone }),
    ]
    function managerOf(logs) {
        const m = manager(logs[0])
        m.sampleLogs = logs
        m.buildFlatRows()
        for (const r of m.flatRows) m.testResults[r.key] = { ...RESULT }
        return m
    }

    it('같은 시료번호 안에서 AW가 갈리면 mixed로 잡는다', () => {
        const m = managerOf(pair('Y', 'N'))
        expect(m.checkOptionalConsent(m.flatRows).mixed).toEqual(['321'])
        const same = managerOf(pair('Y', 'Y'))
        expect(same.checkOptionalConsent(same.flatRows).mixed).toEqual([])
        // 필드 없음과 'N'은 같은 미동의다 — 섞여도 경고하지 않는다
        const legacy = managerOf(pair(undefined, 'N'))
        expect(legacy.checkOptionalConsent(legacy.flatRows).mixed).toEqual([])
    })

    it('AW가 섞였으면 확인을 묻고, 취소하면 다운로드하지 않는다', async () => {
        const m = managerOf(pair('Y', 'N'))
        let asked = null, downloaded = false
        const saved = globalThis.confirm
        globalThis.confirm = (msg) => { asked = msg; return false }
        m.downloadBuffer = () => { downloaded = true }
        try { await m.exportToHeuktoram() } finally { globalThis.confirm = saved }
        expect(asked).toContain('321')
        expect(downloaded).toBe(false)
    })

    it('섞이지 않았으면 묻지 않고 내보낸다', async () => {
        const m = managerOf(pair('Y', 'Y'))
        let asked = false, downloaded = false
        const saved = globalThis.confirm
        globalThis.confirm = () => { asked = true; return true }
        m.downloadBuffer = () => { downloaded = true }
        try { await m.exportToHeuktoram() } finally { globalThis.confirm = saved }
        expect(asked).toBe(false)
        expect(downloaded).toBe(true)
    })

    it('동의했지만 휴대전화가 아니어서 비운 시료번호를 알린다', async () => {
        const m = managerOf(pair('Y', 'Y', '054-672-1234'))
        expect(m.checkOptionalConsent(m.flatRows).nonMobile).toEqual(['321'])
        const toasts = []
        const saved = window.showToast
        window.showToast = (msg, type) => toasts.push({ msg, type })
        m.downloadBuffer = () => {}
        try { await m.exportToHeuktoram() } finally { window.showToast = saved }
        expect(toasts.find(t => t.type === 'warning')?.msg).toContain('321')
    })

    it('미동의 행의 유선 번호는 알림 대상이 아니다', () => {
        const m = managerOf(pair('N', 'N', '054-672-1234'))
        expect(m.checkOptionalConsent(m.flatRows).nonMobile).toEqual([])
    })
})

describe('흙토람 내보내기 실행 — 다운로드될 파일을 실물과 대조', () => {
    let out, outWs, sheetXml
    beforeAll(async () => {
        const buf = await exportBytes(soilLog())
        out = await JSZipModule.loadAsync(buf)
        outWs = XLSX.read(new Uint8Array(buf), { type: 'array', cellStyles: true }).Sheets[SHEET]
        sheetXml = await out.file('xl/worksheets/sheet1.xml').async('string')
    })

    it('시트명·범위·1~4행 셀이 실물과 같다 (안내문은 예시 문장만 다르다)', () => {
        expect(outWs).toBeTruthy()
        expect(outWs['!ref']).toBe('A1:BL6')
        for (const r of [1, 3, 4]) {
            for (let c = 0; c < COLS; c++) {
                const o = val(outWs, col(c) + r)
                expect(o, `${col(c)}${r}`).toBe(real(col(c) + r))
            }
        }
        expect(lf(outWs.A2.v)).toBe(expectedGuide())
    })

    it('병합·행 높이·숨김 열이 실물과 같다', () => {
        const norm = (ms) => ms.map(m => XLSX.utils.encode_range(m)).sort()
        expect(norm(outWs['!merges'])).toEqual(norm(ws['!merges']))
        expect(outWs['!rows'].slice(0, 4).map(r => r.hpt)).toEqual(ws['!rows'].slice(0, 4).map(r => r.hpt))
        const hidden = (cols) => cols.map((c, i) => (c && c.hidden ? i : null)).filter(i => i !== null)
        expect(hidden(outWs['!cols'])).toEqual(hidden(ws['!cols']))
    })

    it('검증이 F·G·AG로 들어가고 포장 보정을 거쳤다', async () => {
        expect([...sheetXml.matchAll(/sqref="([A-Z]+)5:/g)].map(m => m[1])).toEqual(['F', 'G', 'AG'])
        expect(Object.keys(out.files)[0]).toBe('[Content_Types].xml')
        expect(await out.file('[Content_Types].xml').async('string')).not.toContain('binary.macroEnabled.main')
    })

    it('데이터 행: 경작자 정보는 채우고 조회용은 비며, 동의는 Y·N·Y다', () => {
        expect(outWs.T5.v).toBe('합성농가')
        for (const a of ['AC5', 'AD5', 'AE5']) expect(outWs[a]?.v ?? '', a).toBe('')
        expect(['AV5', 'AW5', 'AX5'].map(a => outWs[a].v)).toEqual(['Y', 'N', 'Y'])
        expect(outWs.AF5.v).toBe('벼')
        expect(outWs.AT5.v).toBe(RESULT.NH4N)
    })
})

// 흙토람 업로드 거부(SAMPL-1-186) — 포장(ZIP) 수준 계약.
// 소유자 업로드 시험 이력과 미확인 사항은 docs-internal/ai-pm/SAMPL-1-186/SAMPL-1-186-direction.md.
// 이 테스트는 포장 구조까지만 증명한다 — 흙토람이 받아들이는지는 증명하지 못한다.
describe('흙토람 xlsx 포장 — 업로드 거부 방지', () => {
    // HeuktoramManager는 export되지 않아 소스에서 메서드 본문을 꺼내 실행한다.
    const method = (name, async = false) => {
        const m = SRC.match(new RegExp(`\\n    ${async ? 'async ' : ''}${name}\\(([^)]*)\\) \\{([\\s\\S]*?)\\n    \\}\\n`))
        expect(m, `${name} 본문을 찾지 못했다`).toBeTruthy()
        const Fn = async ? Object.getPrototypeOf(async function () {}).constructor : Function
        return new Fn('window', ...m[1].split(',').map(s => s.trim()).filter(Boolean), m[2])
    }

    let JSZip, self
    beforeAll(async () => {
        JSZip = (await import('jszip')).default
        const win = { JSZip }
        const bind = (name, async) => { const f = method(name, async); return (...a) => f.call(self, win, ...a) }
        self = {
            finalizeXlsxPackage: bind('finalizeXlsxPackage', true),
            injectDataValidations: bind('injectDataValidations', true),
            buildDataValidationsXml: bind('buildDataValidationsXml'),
            buildDataValidations: bind('buildDataValidations'),
        }
    })

    const BIN = '<Default Extension="bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/>'

    /** 프로덕션과 같은 write 옵션의 실제 SheetJS 출력 */
    const sheetJsOutput = () => {
        const wb = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], ['1', '2']]), '검정정보일괄입력')
        return XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    }
    const names = async (buf) => Object.keys((await JSZip.loadAsync(buf)).files)
    const ctOf = async (buf) => (await JSZip.loadAsync(buf)).file('[Content_Types].xml').async('string')

    it('전제: SheetJS 원본 출력은 xlsb bin 선언을 갖고 있다 (이게 사라지면 이 수정이 불필요해졌는지 재확인)', async () => {
        expect(await ctOf(sheetJsOutput())).toContain('binary.macroEnabled.main')
    })

    it('보정 후 [Content_Types].xml이 ZIP 첫 엔트리이고 xlsb bin 선언이 없다', async () => {
        const out = await self.finalizeXlsxPackage(sheetJsOutput())
        expect((await names(out))[0]).toBe('[Content_Types].xml')
        expect(await ctOf(out)).not.toContain('binary.macroEnabled.main')
    })

    it('보정은 그 한 줄만 지운다 — 다른 Default·Override와 다른 엔트리 내용은 그대로다', async () => {
        const src = sheetJsOutput()
        const out = await self.finalizeXlsxPackage(src)
        expect(await ctOf(out)).toBe((await ctOf(src)).replace(BIN, ''))
        const a = await JSZip.loadAsync(src), b = await JSZip.loadAsync(out)
        expect(Object.keys(b.files).sort()).toEqual(Object.keys(a.files).sort())
        for (const n of Object.keys(a.files)) {
            if (n === '[Content_Types].xml' || a.files[n].dir) continue
            expect(await b.file(n).async('string'), n).toBe(await a.file(n).async('string'))
        }
    })

    it('나머지 엔트리의 상대 순서는 유지된다', async () => {
        const src = await names(sheetJsOutput())
        const out = await names(await self.finalizeXlsxPackage(sheetJsOutput()))
        expect(out.slice(1)).toEqual(src.filter(n => n !== '[Content_Types].xml'))
    })

    it('선언이 원래 없으면(SheetJS가 바뀐 경우) 오류 없이 통과하고 순서만 맞춘다', async () => {
        const z = await JSZip.loadAsync(sheetJsOutput())
        z.file('[Content_Types].xml', (await z.file('[Content_Types].xml').async('string')).replace(BIN, ''))
        const out = await self.finalizeXlsxPackage(await z.generateAsync({ type: 'arraybuffer' }))
        expect((await names(out))[0]).toBe('[Content_Types].xml')
        expect(await ctOf(out)).not.toContain('binary.macroEnabled.main')
    })

    it('[Content_Types].xml이 없으면 조용히 통과하지 않고 던진다', async () => {
        const z = await JSZip.loadAsync(sheetJsOutput())
        z.remove('[Content_Types].xml')
        await expect(self.finalizeXlsxPackage(await z.generateAsync({ type: 'arraybuffer' }))).rejects.toThrow()
    })

    it('JSZip이 없으면 조용히 통과하지 않고 던진다', async () => {
        const f = method('finalizeXlsxPackage', true)
        await expect(f.call({}, {}, sheetJsOutput())).rejects.toThrow('JSZip')
    })

    it('검증 목록이 비어 injectDataValidations가 원본을 그대로 돌려줘도 보정은 적용된다', async () => {
        const src = sheetJsOutput()
        const passthrough = await self.injectDataValidations(src, [])
        expect(await ctOf(passthrough)).toContain('binary.macroEnabled.main')   // 이 분기는 재압축하지 않는다
        const out = await self.finalizeXlsxPackage(passthrough)
        expect((await names(out))[0]).toBe('[Content_Types].xml')
        expect(await ctOf(out)).not.toContain('binary.macroEnabled.main')
    })

    it('데이터 검증이 주입된 출력도 보정 후 검증이 그대로 남는다', async () => {
        const out = await self.finalizeXlsxPackage(
            await self.injectDataValidations(sheetJsOutput(), self.buildDataValidations(3)))
        const sheet = await (await JSZip.loadAsync(out)).file('xl/worksheets/sheet1.xml').async('string')
        expect(sheet).toContain('<dataValidations count="3">')
        expect(sheet).toContain('sqref="F5:F1048576"')
        expect((await names(out))[0]).toBe('[Content_Types].xml')
    })

    // 정상 입력으로는 재검증 throw에 닿을 수 없어, 두 번째 loadAsync(재검증)에 위조 ZIP을 돌려주는 JSZip으로 깬다.
    const finalizeWithForgedCheck = async (forgedBuf) => {
        let loads = 0
        const Fake = function () { return new JSZip() }
        Fake.loadAsync = (buf) => JSZip.loadAsync(++loads === 2 ? forgedBuf : buf)
        const f = method('finalizeXlsxPackage', true)
        return f.call({}, { JSZip: Fake }, sheetJsOutput())
    }

    /** CT 위치와 bin 선언 유무를 독립적으로 정하는 위조 ZIP — 두 조건이 서로를 가리지 않게 한다. */
    const forgeZip = async ({ ctFirst, keepBin }) => {
        const src = await JSZip.loadAsync(sheetJsOutput())
        const ct = (await ctOf(await src.generateAsync({ type: 'arraybuffer' }))).replace(keepBin ? '' : BIN, '')
        const forged = new JSZip()
        const add = async () => {
            for (const n of Object.keys(src.files)) {
                if (n !== '[Content_Types].xml' && !src.files[n].dir) {
                    forged.file(n, await src.file(n).async('uint8array'), { createFolders: false })
                }
            }
        }
        if (ctFirst) forged.file('[Content_Types].xml', ct, { createFolders: false })
        await add()
        if (!ctFirst) forged.file('[Content_Types].xml', ct, { createFolders: false })
        return forged.generateAsync({ type: 'arraybuffer' })
    }

    it('재검증이 첫 엔트리가 CT가 아님을 보면 던진다 — bin 선언은 이미 없는 상태에서', async () => {
        const buf = await forgeZip({ ctFirst: false, keepBin: false })
        expect((await names(buf))[0]).not.toBe('[Content_Types].xml')
        expect(await ctOf(buf)).not.toContain('binary.macroEnabled.main')
        await expect(finalizeWithForgedCheck(buf)).rejects.toThrow('xlsx 포장 보정 실패')
    })

    it('재검증이 xlsb bin 선언이 남은 것을 보면 던진다 — CT는 이미 첫 엔트리인 상태에서', async () => {
        const buf = await forgeZip({ ctFirst: true, keepBin: true })
        expect((await names(buf))[0]).toBe('[Content_Types].xml')
        expect(await ctOf(buf)).toContain('binary.macroEnabled.main')
        await expect(finalizeWithForgedCheck(buf)).rejects.toThrow('xlsx 포장 보정 실패')
    })

    it('재검증을 통과하는 정상 결과는 던지지 않는다 (위 두 테스트가 항상 던지는 목이 아님을 보증)', async () => {
        const out = await self.finalizeXlsxPackage(sheetJsOutput())
        await expect(finalizeWithForgedCheck(out)).resolves.toBeInstanceOf(ArrayBuffer)
    })

    it('흙토람·공익직불제 두 내보내기 모두 보정을 거쳐 다운로드한다', () => {
        for (const fn of ['exportToHeuktoram', 'exportToGongik']) {
            const body = SRC.match(new RegExp(`async ${fn}\\(\\) \\{[\\s\\S]*?\\n    \\}\\n`))[0]
            expect(body, fn).toMatch(/this\.downloadBuffer\(patchedBuffer,/)
            expect(body, `${fn}: patchedBuffer가 finalizeXlsxPackage 결과여야 한다`)
                .toMatch(/const patchedBuffer = await this\.finalizeXlsxPackage\(\s*await this\.injectDataValidations\(/)
        }
    })
})

describe('farmerId가 있어도 흙토람·공익직불제 출력은 그대로 (SAMPL-1-190)', () => {
    // 클래스를 소스에서 꺼낸다(DOMContentLoaded 생성자는 init이 DOM을 요구). 생성자 없이 실제 메서드를 쓴다
    const Manager = new Function(`${SRC}\nreturn HeuktoramManager;`)()   // eslint-disable-line no-new-func

    const soilLog = (over = {}) => ({
        id: 'log-1', receptionNumber: '321', date: '2027-01-05', name: '김철수', phoneNumber: '010-1234-5678',
        address: '경상북도 봉화군 봉화읍 내성리 100', subCategory: '논', landClass1: '논', purpose: '일반',
        lotAddress: '경상북도 봉화군 봉화읍 내성리 100', area: '1000', cropsDisplay: '벼',
        parcels: [{ id: 'p1', lotAddress: '경상북도 봉화군 봉화읍 내성리 100', isMountain: false,
            subLots: [{ lotAddress: '경상북도 봉화군 봉화읍 내성리 100-1', crops: [{ name: '콩', area: '50' }] }],
            crops: [{ name: '벼', area: '1000', code: '' }], category: '논', purpose: '일반', note: '' }],
        createdAt: '2027-01-05T01:00:00.000Z', ...over
    })
    const FARMER = { farmerId: 'FM-AB12C-DE34F', farmerBasis: 'applicant',
        farmerReview: { reasons: ['applicant-type-unknown'], candidateIds: ['FM-ZZ99Z-ZZ99Z'] } }

    /** 실제 buildFlatRows → build*WorksheetData → aoa_to_sheet 셀 값 */
    function cells(log, builder) {
        const m = Object.create(Manager.prototype)
        Object.assign(m, { selectedYear: '2027', testResults: {}, selectedKeys: new Set(),
            preSelectedLogIds: null, collectYearInput: { value: '2027' }, sampleLogs: [log] })
        m.buildFlatRows()
        const ws = XLSX.utils.aoa_to_sheet(m[builder](m.flatRows))
        const out = {}
        for (const [addr, c] of Object.entries(ws)) if (!addr.startsWith('!')) out[addr] = c.v
        return { out, rows: m.flatRows.length }
    }

    it('공익직불제 채취자명·경작자명 fallback: 이름이 빈 레코드에 farmerReview·farmerId가 새지 않는다', () => {
        const plain = cells(soilLog({ name: '' }), 'buildGongikWorksheetData')
        const linked = cells(soilLog({ name: '', ...FARMER }), 'buildGongikWorksheetData')
        expect(plain.rows).toBe(2)
        expect(linked.out).toEqual(plain.out)
        const text = JSON.stringify(linked.out)
        expect(text).toContain('내성리')
        expect(text).not.toMatch(/FM-|applicant|reasons/)
    })

    for (const builder of ['buildWorksheetData', 'buildGongikWorksheetData']) {
        it(`${builder}: farmerId·farmerBasis·farmerReview가 있는 레코드와 없는 레코드의 셀이 같다`, () => {
            const plain = cells(soilLog(), builder)
            const linked = cells(soilLog(FARMER), builder)
            expect(plain.rows).toBe(2) // 필지 + 하위필지 — 데이터 행이 실제로 만들어졌는지
            expect(linked.out).toEqual(plain.out)
            const text = JSON.stringify(linked.out)
            expect(text, '데이터 행 값이 실제로 들어갔는지').toContain('내성리')
            expect(text).not.toContain('FM-')
            expect(text).not.toContain('applicant')
        })
    }
})
