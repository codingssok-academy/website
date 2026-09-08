import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const result = JSON.parse(execFileSync(process.execPath, ['scripts/fresh-dependency-inventory.mjs'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));
test('reports fresh SQL definitions and explicitly labels static evidence', () => {
    assert.equal(result.mode, 'static-only-no-network');
    assert(result.declaredTables.includes('students'));
    assert(result.declaredTables.includes('direct_messages'));
    assert(result.caveat.includes('not reachability or live schema proof'));
});
test('finds known unresolved student learning dependencies with source locations', () => {
    for (const name of ['student_code_saves', 'study_progress', 'user_badges', 'messages']) {
        assert(result.tablesNotDeclared.some(r => r.name === name && r.files.length));
    }
    assert(result.references.every(r => r.file.startsWith('src/') && r.line > 0));
});
test('excludes test files and ordinary JavaScript Array/Buffer calls', () => {
    assert(result.references.every(r => !r.file.includes('__tests__') && !/\.(test|spec)\./.test(r.file)));
    assert(!result.references.some(r => r.name.startsWith('base64')));
    assert(result.dynamicReview.length > 0);
});
