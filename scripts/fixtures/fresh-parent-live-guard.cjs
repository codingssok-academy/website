// Test-process preload. Only the fresh-test project and one fake Notion page.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:", "^\\./fresh-parent-integration-offline\\.cjs$"] }] */
if (process.env.FRESH_PARENT_OFFLINE === '1') require('./fresh-parent-integration-offline.cjs');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
assert.equal(process.env.FRESH_PARENT_INTEGRATION, 'private-only');
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, 'https://opcdcuedhwyuyhzaubpu.supabase.co');
assert(!process.env.VERCEL);
assert(process.env.FRESH_NOTION_COUNTER);
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, ...args) {
    if (event === 'request') args[1].setHeader('x-fresh-lab-run', process.env.FRESH_LAB_RUN);
    return emit.call(this, event, ...args);
};
const native = globalThis.fetch;
const sid = '11111111-1111-4111-8111-111111111111';
let calls = 0;
globalThis.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    const method = options.method || 'GET';
    assert(!url.username && !url.password && ++calls <= 40);
    if (url.origin === 'https://opcdcuedhwyuyhzaubpu.supabase.co') {
        if (url.pathname === '/rest/v1/students' && method === 'GET') {
            assert([`eq.${sid}`, `in.(${sid})`].includes(url.searchParams.get('id')));
        } else {
            assert.equal(url.pathname, '/rest/v1/rpc/codingssok_verify_student_access_code');
            assert.equal(method, 'POST');
            const body = JSON.parse(options.body);
            assert.equal(body.p_student_name, '가짜통합학생');
            assert.equal(body.p_purpose, 'parent_access');
        }
    } else {
        assert.equal(url.origin, 'https://api.notion.com');
        const allowed = new Map([
            ['/v1/databases/34d4099d-c729-484f-b3dd-3fd8a345d811/query', 'POST'],
            ['/v1/pages/3d49bd0e-91c9-8161-99f7-ccf8656477a2', 'GET'],
            ['/v1/blocks/3d49bd0e-91c9-8161-99f7-ccf8656477a2/children', 'GET'],
        ]);
        assert.equal(allowed.get(url.pathname), method);
        fs.appendFileSync(process.env.FRESH_NOTION_COUNTER, '1\n');
    }
    return native(input, { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) });
};
// Prevent legacy HTTP clients from reaching services outside the fetch guard.
for (const client of [http, https]) {
    for (const name of ['request', 'get']) {
        const original = client[name];
        client[name] = function (input, ...args) {
            const host = typeof input === 'string' || input instanceof URL ? new URL(input).hostname : input?.hostname || input?.host;
            assert(['127.0.0.1', 'localhost', '::1'].includes(host));
            return original.call(this, input, ...args);
        };
    }
}
