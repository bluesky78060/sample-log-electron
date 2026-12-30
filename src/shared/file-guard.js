// main 프로세스 파일 경로 검증 (SAMPL-1-231). index.js 에서 분리해 실제 파일시스템으로 테스트한다.
'use strict';
const { isInsideDir } = require('./path-allow');

/**
 * @param {object} deps
 * @param {typeof import('node:fs')} deps.fs
 * @param {typeof import('node:path')} deps.path
 * @param {() => string[]} deps.getAllowedDirs 기본 허용 폴더 + 사용자가 설정한 자동저장 폴더
 * @param {() => string} deps.getSettingsPath 렌더러가 쓰면 안 되는 권한 설정 파일
 */
function createFileGuard({ fs, path, getAllowedDirs, getSettingsPath }) {
    // 저장 창에서 고른 파일 — 선택 당시 해석한 실제 대상에 결부하고 창(sender)별 1회용이다.
    const saveGrants = new Map();
    const grantKey = (senderId, abs) => `${senderId}\0${abs}`;

    // 파일이 있으면 그 realpath, 없으면 부모 realpath + 파일명
    async function resolveReal(absolutePath) {
        // 끊어진 심볼릭 링크는 access 가 실패해 부모 폴더 경로로 오인되지만, 쓰면 링크 대상에 만들어진다
        const st = await fs.promises.lstat(absolutePath).catch(() => null);
        if (st?.isSymbolicLink()) return await fs.promises.realpath(absolutePath);
        try {
            await fs.promises.access(absolutePath);
            return await fs.promises.realpath(absolutePath);
        } catch {
            const parentDir = path.dirname(absolutePath);
            try {
                await fs.promises.access(parentDir);
                return path.join(await fs.promises.realpath(parentDir), path.basename(absolutePath));
            } catch {
                return absolutePath;
            }
        }
    }
    const same = (a, b) => path.relative(a, b) === '';

    async function grantSaveTarget(senderId, filePath) {
        const abs = path.resolve(filePath);
        try {
            saveGrants.set(grantKey(senderId, abs), await resolveReal(abs));
        } catch { /* 끊어진 링크 등 — 권한을 주지 않는다 */ }
    }
    function consumeSaveGrant(senderId, filePath) {
        saveGrants.delete(grantKey(senderId, path.resolve(filePath)));
    }

    /**
     * @param {string} filePath
     * @param {{forWrite?: boolean, senderId?: number}} [opts] forWrite 일 때만 저장 창 선택 허용·설정 파일 보호가 적용된다
     * @returns {Promise<{valid: boolean, resolvedPath?: string, error?: string}>}
     */
    async function validateFilePath(filePath, { forWrite = false, senderId } = {}) {
        if (!filePath || typeof filePath !== 'string') {
            return { valid: false, error: '유효하지 않은 파일 경로입니다.' };
        }
        if (filePath.includes('\0')) {
            return { valid: false, error: '잘못된 파일 경로입니다. (null byte detected)' };
        }

        const dangerousPatterns = [
            '../', '..\\', '..%2F', '..%5C', '%2e%2e%2f', '%2e%2e%5c',
            '..%252f', '..%255c', '/../', '/..\\', '\\..\\'
        ];
        for (const pattern of dangerousPatterns) {
            if (filePath.toLowerCase().includes(pattern.toLowerCase())) {
                return { valid: false, error: '상대 경로 패턴이 감지되었습니다.' };
            }
        }
        if (/%[0-9a-fA-F]{2}/.test(filePath)) {
            return { valid: false, error: 'URL 인코딩된 경로는 허용되지 않습니다.' };
        }
        const basename = path.basename(filePath);
        if (basename && /[<>:"|?*\x00-\x1f\\]/.test(basename)) {
            return { valid: false, error: '파일명에 허용되지 않은 문자가 포함되어 있습니다.' };
        }

        try {
            const absolutePath = path.resolve(filePath);
            const realPath = await resolveReal(absolutePath);

            // 자동저장 폴더 등 권한을 정하는 settings.json 은 일반 쓰기 IPC 로 바꿀 수 없다
            if (forWrite) {
                const settingsAbs = path.resolve(getSettingsPath());
                if (same(settingsAbs, absolutePath) || same(await resolveReal(settingsAbs), realPath)) {
                    return { valid: false, error: '설정 파일은 직접 쓸 수 없습니다.' };
                }
            }

            const allowedChecks = await Promise.all(getAllowedDirs().map(async (allowedDir) => {
                try {
                    return isInsideDir(await resolveReal(allowedDir), realPath);
                } catch {
                    return false;
                }
            }));
            let allowed = allowedChecks.some(Boolean);

            // 저장 창에서 사용자가 고른 파일: 선택 당시의 실제 대상과 지금 대상이 같을 때만. 읽기·다른 창에는 적용하지 않는다
            if (!allowed && forWrite && senderId !== undefined) {
                const granted = saveGrants.get(grantKey(senderId, absolutePath));
                allowed = granted !== undefined && same(granted, realPath);
            }

            if (!allowed) return { valid: false, error: '허용되지 않은 경로입니다.' };
            return { valid: true, resolvedPath: realPath };
        } catch (error) {
            return { valid: false, error: '경로 검증 중 오류가 발생했습니다.' };
        }
    }

    return { validateFilePath, grantSaveTarget, consumeSaveGrant };
}

module.exports = { createFileGuard };
