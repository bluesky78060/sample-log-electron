import { describe, it, expect, beforeAll } from 'vitest'

// soil-log-record.js → window.SoilLogRecord.buildSoilLogRecord
let build
let resolveCat, resolvePur, cropsFromDisplay
beforeAll(async () => {
    await import('../../src/soil/soil-log-record.js')
    build = window.SoilLogRecord.buildSoilLogRecord
    resolveCat = window.SoilLogRecord.resolveParcelCategory
    resolvePur = window.SoilLogRecord.resolveParcelPurpose
    cropsFromDisplay = window.SoilLogRecord.cropsFromDisplay
})

const parcel = (over = {}) => ({
    lotAddress: '봉화군 봉화읍 내성리 123',
    isMountain: false,
    subLots: [{ id: 's1' }],
    crops: [{ name: '벼', area: '1000' }, { name: '콩', area: '500' }],
    category: '논',
    purpose: '일반재배',
    note: '비고',
    ...over,
})

// 신규 등록: commonData에 createdAt/updatedAt 포함 (메인 submitForm 신규 분기)
const commonNew = {
    date: '2026-06-04', name: '홍길동', phoneNumber: '010', address: '주소',
    subCategory: '-', purpose: '무농약', landClass1: '농가의뢰', receptionMethod: '-',
    note: '', createdAt: 'C', updatedAt: 'U',
}
// 그룹 수정: commonData에 updatedAt만 (createdAt/isComplete는 existingLog에서 보존)
const commonGroup = {
    date: '2026-06-04', name: '홍길동', phoneNumber: '010', address: '주소',
    subCategory: '-', purpose: '무농약', landClass1: '농가의뢰', receptionMethod: '-',
    note: '', updatedAt: 'U',
}

describe('buildSoilLogRecord — 신규 단일(필지 단위)', () => {
    const r = () => build(parcel(), {
        receptionNumber: '5', commonData: commonNew, groupId: 'g1',
        index: 0, totalParcels: 2, isGroupEdit: false,
    })

    it('공통 필드 + commonData spread', () => {
        const rec = r()
        expect(rec.receptionNumber).toBe('5')
        expect(rec.groupId).toBe('g1')
        expect(rec.parcelIndex).toBe(1)
        expect(rec.totalParcels).toBe(2)
        expect(rec.name).toBe('홍길동')
        expect(rec.landClass1).toBe('농가의뢰')   // 메인 고유 필드
        expect(rec.createdAt).toBe('C')           // commonData에서
        expect(rec.updatedAt).toBe('U')
    })
    it('parcel.category/purpose가 commonData보다 우선', () => {
        const rec = r()
        expect(rec.subCategory).toBe('논')      // parcel.category
        expect(rec.purpose).toBe('일반재배')     // parcel.purpose
    })
    it('단일 모드: 작물 전체 합산 area, join cropsDisplay, subLots 복제', () => {
        const rec = r()
        expect(rec.area).toBe('1500')                  // 1000+500
        expect(rec.cropsDisplay).toBe('벼, 콩')
        expect(rec.parcels[0].subLots).toEqual([{ id: 's1' }])
        expect(rec.parcels[0].crops).toHaveLength(2)
        expect(rec.cropIndex).toBeUndefined()          // 단일 모드는 cropIndex 없음
    })
    it('신규 모드: isComplete/businessRegNo/basePnu 필드 없음(기존 동작 보존)', () => {
        const rec = r()
        expect('isComplete' in rec).toBe(false)
        expect('businessRegNo' in rec).toBe(false)
        expect('basePnu' in rec).toBe(false)
    })
})

describe('buildSoilLogRecord — 신규 분할(작물별)', () => {
    const r = () => build(parcel(), {
        receptionNumber: '5-1', commonData: commonNew, groupId: 'g1',
        index: 0, totalParcels: 2, crop: { name: '콩', area: '500' }, cropIndex: 1, isGroupEdit: false,
    })
    it('분할 모드: 단일 작물 area/cropsDisplay, subLots 미복제, cropIndex', () => {
        const rec = r()
        expect(rec.area).toBe('500')
        expect(rec.cropsDisplay).toBe('콩')
        expect(rec.parcels[0].subLots).toEqual([])     // 분할은 subLots 미복제
        expect(rec.parcels[0].crops).toEqual([{ name: '콩', area: '500' }])
        expect(rec.cropIndex).toBe(2)                  // cropIndex+1
    })
    it('메인 키 순서 보존: cropIndex가 parcelIndex 뒤, totalParcels 앞', () => {
        const rec = r()
        const keys = Object.keys(rec)
        expect(keys.indexOf('cropIndex')).toBe(keys.indexOf('parcelIndex') + 1)
        expect(keys.indexOf('cropIndex')).toBeLessThan(keys.indexOf('totalParcels'))
    })
})

describe('buildSoilLogRecord — 그룹수정(existingLog 보존)', () => {
    const existing = {
        id: 'old-id', createdAt: 'OLD-C', isComplete: true,
    }
    it('id/createdAt/isComplete 보존 (메인은 gongik/basePnu/businessRegNo 미주입)', () => {
        const rec = build(parcel(), {
            receptionNumber: '5', commonData: commonGroup, groupId: 'g1',
            index: 0, totalParcels: 1, isGroupEdit: true, existingLog: existing,
        })
        expect(rec.id).toBe('old-id')
        expect(rec.createdAt).toBe('OLD-C')
        expect(rec.isComplete).toBe(true)
        // 메인 인라인은 이 필드들을 주입하지 않음 (commonData/별도 경로로 흐름)
        expect('businessRegNo' in rec).toBe(false)
        expect('basePnu' in rec).toBe(false)
        expect('gongikOrder' in rec).toBe(false)
    })
    it('그룹수정 + 분할 조합: 보존 필드와 cropIndex가 함께 작동', () => {
        const rec = build(parcel(), {
            receptionNumber: '5-1', commonData: commonGroup, groupId: 'g1',
            index: 0, totalParcels: 1, crop: { name: '콩', area: '500' }, cropIndex: 1,
            isGroupEdit: true, existingLog: existing,
        })
        expect(rec.cropIndex).toBe(2)
        expect(rec.area).toBe('500')
        expect(rec.cropsDisplay).toBe('콩')
        expect(rec.parcels[0].subLots).toEqual([])
        expect(rec.id).toBe('old-id')
        expect(rec.createdAt).toBe('OLD-C')
        expect(rec.isComplete).toBe(true)
    })
    it('existingLog 없으면(인덱스 초과) 기본값으로 보존 필드 채움', () => {
        const rec = build(parcel(), {
            receptionNumber: '6', commonData: commonGroup, groupId: 'g1',
            index: 1, totalParcels: 2, isGroupEdit: true, existingLog: undefined, now: 'NOW',
        })
        expect(rec.id).toBeTruthy()           // 새 id 생성
        expect(rec.createdAt).toBe('NOW')
        expect(rec.isComplete).toBe(false)
    })
})

describe('buildSoilLogRecord — 엣지', () => {
    it('빈 작물명 → cropsDisplay 하이픈', () => {
        const rec = build(parcel({ crops: [{ name: '', area: '0' }] }), {
            receptionNumber: '1', commonData: commonNew, groupId: 'g', index: 0, totalParcels: 1, isGroupEdit: false,
        })
        expect(rec.cropsDisplay).toBe('-')
    })
    it('isMountain/parcel 필드 매핑', () => {
        const rec = build(parcel({ isMountain: true }), {
            receptionNumber: '1', commonData: commonNew, groupId: 'g', index: 0, totalParcels: 1, isGroupEdit: false,
        })
        expect(rec.parcels[0].isMountain).toBe(true)
        expect(rec.lotAddress).toBe('봉화군 봉화읍 내성리 123')
    })
})

describe('폼 복원 폴백 (SAMPL-1-119) — resolveParcelCategory', () => {
    it('필지별 값이 있으면 그대로 사용', () => {
        expect(resolveCat('밭', { subCategory: '논' })).toBe('밭')
    })
    it('필지별 값 비면 최상위 subCategory로 폴백', () => {
        expect(resolveCat('', { subCategory: '논' })).toBe('논')
        expect(resolveCat(undefined, { subCategory: '과수' })).toBe('과수')
    })
    it("'-' 센티넬 subCategory는 빈 문자열로 처리", () => {
        expect(resolveCat('', { subCategory: '-' })).toBe('')
    })
    it('둘 다 없으면 빈 문자열', () => {
        expect(resolveCat('', {})).toBe('')
        expect(resolveCat('', null)).toBe('')
    })
})

describe('폼 복원 폴백 (SAMPL-1-119) — resolveParcelPurpose', () => {
    it('필지별 값 우선', () => {
        expect(resolvePur('무농약', { purpose: 'GAP' })).toBe('무농약')
    })
    it('필지별 값 비면 최상위 purpose로 폴백', () => {
        expect(resolvePur('', { purpose: '일반재배' })).toBe('일반재배')
    })
    it('둘 다 없으면 빈 문자열', () => {
        expect(resolvePur('', {})).toBe('')
        expect(resolvePur(undefined, null)).toBe('')
    })
})

describe('폼 복원 폴백 (SAMPL-1-119) — cropsFromDisplay', () => {
    it('단일 작물: area 부여', () => {
        expect(cropsFromDisplay({ cropsDisplay: '고추', area: '1000' }))
            .toEqual([{ name: '고추', area: '1000' }])
    })
    it('콤마 결합형: 첫 작물에만 area, 나머지는 빈 면적', () => {
        expect(cropsFromDisplay({ cropsDisplay: '고추, 배추', area: '1500' }))
            .toEqual([{ name: '고추', area: '1500' }, { name: '배추', area: '' }])
    })
    it("빈 cropsDisplay/'-' 센티넬은 빈 배열", () => {
        expect(cropsFromDisplay({ cropsDisplay: '', area: '1000' })).toEqual([])
        expect(cropsFromDisplay({ cropsDisplay: '-', area: '1000' })).toEqual([])
        expect(cropsFromDisplay(null)).toEqual([])
    })
    it('area 없으면 빈 문자열', () => {
        expect(cropsFromDisplay({ cropsDisplay: '벼' })).toEqual([{ name: '벼', area: '' }])
    })
})

describe('동치성: buildSoilLogRecord vs 기존 인라인 객체 리터럴', () => {
    // 메인 submitForm 인라인 레코드 조립 재현 (회귀 가드)
    // crypto.randomUUID로 생성되는 id/parcels[0].id는 제외하고 비교
    const stripIds = (rec) => {
        const { id, parcels, ...rest } = rec
        const p = parcels.map(({ id: _pid, ...pr }) => pr)
        return { ...rest, parcels: p }
    }

    const legacyNewSingle = (parcel, commonData, groupId, index, total) => {
        const parcelSubCategory = parcel.category || commonData.subCategory
        const parcelPurpose = parcel.purpose || commonData.purpose
        return {
            id: 'x', receptionNumber: '5',
            ...commonData,
            subCategory: parcelSubCategory, purpose: parcelPurpose,
            // SAMPL-1-200: 묶음이 아니어도 sampleBundleId: '' 를 명시한다 (Firestore merge)
            groupId, sampleBundleId: '', parcelIndex: index + 1, totalParcels: total,
            parcels: [{
                id: 'x', lotAddress: parcel.lotAddress, isMountain: parcel.isMountain || false,
                subLots: [...parcel.subLots], crops: parcel.crops.map(c => ({ ...c })),
                category: parcel.category || '', purpose: parcel.purpose || '', note: parcel.note || ''
            }],
            lotAddress: parcel.lotAddress,
            area: parcel.crops.reduce((s, c) => s + (parseFloat(c.area) || 0), 0).toString(),
            cropsDisplay: parcel.crops.map(c => c.name).join(', ') || '-'
        }
    }

    const legacyGroupSplit = (parcel, crop, cropIndex, commonData, groupId, index, total, existingLog) => {
        const parcelSubCategory = parcel.category || commonData.subCategory
        const parcelPurpose = parcel.purpose || commonData.purpose
        return {
            id: existingLog?.id || 'x', receptionNumber: '5-1',
            ...commonData,
            subCategory: parcelSubCategory, purpose: parcelPurpose,
            groupId, sampleBundleId: '', parcelIndex: index + 1, cropIndex: cropIndex + 1, totalParcels: total,
            createdAt: existingLog?.createdAt || 'NOW',
            isComplete: existingLog?.isComplete || false,
            parcels: [{
                id: 'x', lotAddress: parcel.lotAddress, isMountain: parcel.isMountain || false,
                subLots: [], crops: [{ ...crop }],
                category: parcel.category || '', purpose: parcel.purpose || '', note: parcel.note || ''
            }],
            lotAddress: parcel.lotAddress,
            area: (parseFloat(crop.area) || 0).toString(),
            cropsDisplay: crop.name || '-'
        }
    }

    it('신규 단일: 필드/값/키순서 동일', () => {
        const built = build(parcel(), {
            receptionNumber: '5', commonData: commonNew, groupId: 'g1',
            index: 0, totalParcels: 2, isGroupEdit: false,
        })
        const legacy = legacyNewSingle(parcel(), commonNew, 'g1', 0, 2)
        expect(stripIds(built)).toEqual(stripIds(legacy))
        expect(Object.keys(stripIds(built))).toEqual(Object.keys(stripIds(legacy)))
    })

    it('그룹수정 분할: 필드/값 동일 (키 집합 기준)', () => {
        const existing = { id: 'old-id', createdAt: 'OLD-C', isComplete: true }
        const built = build(parcel(), {
            receptionNumber: '5-1', commonData: commonGroup, groupId: 'g1',
            index: 0, totalParcels: 1, crop: { name: '콩', area: '500' }, cropIndex: 1,
            isGroupEdit: true, existingLog: existing, now: 'NOW',
        })
        const legacy = legacyGroupSplit(parcel(), { name: '콩', area: '500' }, 1, commonGroup, 'g1', 0, 1, existing)
        expect(stripIds(built)).toEqual(stripIds(legacy))
        // SAMPL-1-147: 그룹 수정이 existingLog를 전개해 폼 밖 필드를 보존하도록 계약이 바뀌면서
        // createdAt/isComplete의 키 위치가 앞으로 이동했다. 키 '순서'는 기능에 영향이 없다 —
        // 엑셀 내보내기는 별도 객체를 명시 순서로 조립하고(soil-script.js:4485-4496),
        // 목록 렌더도 Object.keys를 쓰지 않는다. 그래서 순서가 아니라 키 집합으로 동치를 고정한다.
        expect(Object.keys(stripIds(built)).sort()).toEqual(Object.keys(stripIds(legacy)).sort())
    })

    it('그룹수정: 폼 밖 필드(우편발송일자·공익직불제)를 보존한다 (SAMPL-1-147)', () => {
        const existing = {
            id: 'old-id', createdAt: 'OLD-C', isComplete: true,
            mailDate: '2026-03-05', gongikOrder: '2', gongikBaseYear: '2026',
            businessRegNo: '1234567890', basePnu: '4792025021001230000',
        }
        const built = build(parcel(), {
            receptionNumber: '5', commonData: commonGroup, groupId: 'g1',
            index: 0, totalParcels: 1, isGroupEdit: true, existingLog: existing, now: 'NOW',
        })
        expect(built.mailDate).toBe('2026-03-05')
        expect(built.gongikOrder).toBe('2')
        expect(built.gongikBaseYear).toBe('2026')
        expect(built.businessRegNo).toBe('1234567890')
        expect(built.basePnu).toBe('4792025021001230000')
        // 보존은 그룹 수정 모드에서만 — 신규 등록은 기존 레코드를 이어받지 않는다
        const fresh = build(parcel(), {
            receptionNumber: '6', commonData: commonNew, groupId: 'g1',
            index: 0, totalParcels: 1, isGroupEdit: false, existingLog: existing, now: 'NOW',
        })
        expect(fresh.mailDate).toBeUndefined()
        expect(fresh.gongikOrder).toBeUndefined()
    })

    it('그룹수정 단일: 기존 레코드의 낡은 cropIndex가 남지 않는다 (SAMPL-1-147)', () => {
        // 작물 2개(분할) → 1개로 줄이면 cropIndex가 사라져야 한다
        const existing = { id: 'old-id', createdAt: 'OLD-C', isComplete: false, cropIndex: 2 }
        const built = build(parcel(), {
            receptionNumber: '5', commonData: commonGroup, groupId: 'g1',
            index: 0, totalParcels: 1, isGroupEdit: true, existingLog: existing, now: 'NOW',
        })
        expect('cropIndex' in built).toBe(false)
    })
})

describe('흙토람 선택 동의 — commonData 전파 (SAMPL-1-198)', () => {
    it('신규 등록: 분할 작물 레코드 전부에 같은 동의값이 실린다', () => {
        const p = parcel()
        const recs = p.crops.map((crop, cropIndex) => build(p, {
            receptionNumber: cropIndex ? `5-${cropIndex}` : '5', commonData: { ...commonNew, heuktoramOptionalConsent: 'Y' },
            groupId: 'g1', index: 0, totalParcels: 1, crop, cropIndex,
        }))
        expect(recs.map(r => r.heuktoramOptionalConsent)).toEqual(['Y', 'Y'])
    })

    it("그룹 수정: 기존 'Y'를 폼의 'N'이 필드 삭제 없이 'N'으로 덮는다 (Firestore merge:true)", () => {
        const r = build(parcel(), {
            receptionNumber: '5', commonData: { ...commonGroup, heuktoramOptionalConsent: 'N' }, groupId: 'g1',
            index: 0, totalParcels: 1, isGroupEdit: true,
            existingLog: { id: 'old', createdAt: 'C0', heuktoramOptionalConsent: 'Y' },
        })
        expect(r).toHaveProperty('heuktoramOptionalConsent', 'N')
    })
})

describe('matchCardRecords — 작물 항목이 들고 다니는 원래 id로만 잇는다 (SAMPL-1-201)', () => {
    const log = (id, cropIndex) => ({ id, ...(cropIndex ? { cropIndex } : {}) })
    const match = (logs, slots) => window.SoilLogRecord.matchCardRecords(logs, slots).map(l => l && l.id)
    const split = [log('b1', 1), log('b2', 2)]

    it('표시대로 잇는다 — 순서가 바뀌거나 이름을 고쳐도(표시는 그대로) 같은 레코드', () => {
        expect(match(split, [{ cropNo: 1, tags: ['b2'] }, { cropNo: 2, tags: ['b1'] }])).toEqual(['b2', 'b1'])
    })

    it('지운 작물의 레코드는 누구도 받지 않는다 — 표시 없는 작물(새로 더한 것)은 새 레코드', () => {
        expect(match(split, [{ cropNo: 0, tags: ['b1'] }])).toEqual(['b1'])
        expect(match(split, [{ cropNo: 0, tags: ['b2'] }])).toEqual(['b2'])
        expect(match(split, [{ cropNo: 1, tags: ['b1'] }, { cropNo: 2, tags: [undefined] }])).toEqual(['b1', undefined])
        expect(match(split, [{ cropNo: 1, tags: [undefined] }, { cropNo: 2, tags: ['b2'] }])).toEqual([undefined, 'b2'])
        expect(match(split, [{ cropNo: 0, tags: [undefined] }])).toEqual([undefined])
    })

    it('분할하지 않았던 레코드는 필지 단위 — 표시 없는 단건·첫 작물 자리가 잇고, 둘째 이후는 새 레코드', () => {
        expect(match([log('m')], [{ cropNo: 0, tags: [undefined] }])).toEqual(['m'])
        expect(match([log('m')], [{ cropNo: 1, tags: [undefined] }, { cropNo: 2, tags: [undefined] }])).toEqual(['m', undefined])
        expect(match([log('m')], [{ cropNo: 1, tags: ['m'] }, { cropNo: 2, tags: [undefined] }])).toEqual(['m', undefined])
    })

    it('한 레코드는 한 번만, 카드 밖 레코드를 가리키는 표시는 무시한다', () => {
        expect(match([log('m')], [{ cropNo: 1, tags: ['m'] }, { cropNo: 2, tags: ['m'] }])).toEqual(['m', undefined])
        expect(match(split, [{ cropNo: 0, tags: ['x9'] }])).toEqual([undefined])
        // 표시가 있는 작물은 표시로만 잇는다 — 못 찾았다고 필지 단위 레코드를 가로채지 않는다
        expect(match([log('m')], [{ cropNo: 0, tags: ['x9'] }])).toEqual([undefined])
        expect(match([],[{ cropNo: 0, tags: [undefined] }])).toEqual([undefined])
    })

    it('단건 레코드의 작물이 여럿이면 첫 표시가 잇는다', () => {
        expect(match(split, [{ cropNo: 0, tags: ['b2', 'b1'] }])).toEqual(['b2'])
    })
})

describe('buildSoilLogRecord — 편집 표시는 저장하지 않는다 (SAMPL-1-201)', () => {
    it('작물·하위필지 작물의 원래 id 표시를 뗀다 (분할·단건 모두)', () => {
        const key = window.SoilLogRecord.ORIG_LOG_KEY
        const p = parcel({
            crops: [{ name: '벼', area: '1', [key]: 'o1' }, { name: '콩', area: '2', [key]: 'o2' }],
            subLots: [{ lotAddress: '내성리 1-1', crops: [{ name: '무', area: '3', [key]: 'o3' }] }],
        })
        const single = build(p, { receptionNumber: '5', commonData: commonGroup, groupId: 'g', index: 0, totalParcels: 1 })
        const splitRec = build(p, { receptionNumber: '5', commonData: commonGroup, groupId: 'g', index: 0, totalParcels: 1, crop: p.crops[1], cropIndex: 1 })
        expect(JSON.stringify([single, splitRec])).not.toContain(key)
        expect(single.parcels[0].crops).toEqual([{ name: '벼', area: '1' }, { name: '콩', area: '2' }])
        expect(p.crops[0][key], '폼 상태의 표시는 그대로 둔다').toBe('o1')
    })
})
