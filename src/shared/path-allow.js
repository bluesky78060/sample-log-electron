// main 프로세스 전용 경로 비교 (SAMPL-1-231). path.relative 로 비교해야 `E:\` 같은 드라이브 루트도 맞는다.
'use strict';
const nodePath = require('node:path');

/** target 이 dir 와 같거나 그 안인가. dir 이 드라이브 루트(E:\)여도 동작하고, 다른 드라이브면 false. */
function isInsideDir(dir, target, pathLib = nodePath) {
    const rel = pathLib.relative(dir, target);
    if (rel === '') return true;
    return rel !== '..' && !rel.startsWith('..' + pathLib.sep) && !pathLib.isAbsolute(rel);
}

module.exports = { isInsideDir };
