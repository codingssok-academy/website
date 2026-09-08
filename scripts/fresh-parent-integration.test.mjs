import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runParentIntegration, TEST_ORIGIN, TEST_STUDENT, TEST_NAME } from './lib/fresh-parent-integration.mjs';
const keys = { databaseKey: 'sb_secret_' + 'x'.repeat(30), notionKey: 'ntn_' + 'y'.repeat(30) };
const aid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function lab(fail = '') {
    let user;
    let student = false;
    let pin;
    let stopped = false;
    let reads = 0;
    let checks = 0;
    const requests = [];
    return {
        requests, get stopped() { return stopped; }, get clean() { return !user && !student; },
        preflight: async () => ({ ok: ++checks === 1 ? fail !== 'preflight' : !student && !user }),
        fetcher: async (address, options) => {
            const url = new URL(address);
            assert.equal(url.origin, TEST_ORIGIN);
            assert.equal(options.redirect, 'error');
            assert.equal(options.headers.apikey, keys.databaseKey);
            requests.push([url.pathname, options.method]);
            const body = options.body ? JSON.parse(options.body) : null;
            if (url.pathname === '/auth/v1/admin/users' && options.method === 'GET') return Response.json({ users: user ? [user] : [] });
            if (url.pathname === '/auth/v1/admin/users' && options.method === 'POST') {
                user = { ...body, id: aid };
                if (fail === 'lost-auth-response') throw new Error(keys.databaseKey);
                return Response.json(user);
            }
            if (url.pathname === '/rest/v1/students' && options.method === 'POST') {
                assert.equal(body.id, TEST_STUDENT); assert.equal(body.auth_user_id, aid); student = true;
                if (fail === 'lost-student-response') throw new Error('lost');
                return new Response(null, { status: 201 });
            }
            if (url.pathname === '/rest/v1/rpc/codingssok_issue_student_access_code') { pin = body.p_code; return Response.json(null); }
            if (url.pathname === '/rest/v1/students' && options.method === 'DELETE') {
                assert.equal(url.searchParams.get('id'), `eq.${TEST_STUDENT}`);
                assert.equal(url.searchParams.get('auth_user_id'), `eq.${aid}`);
                assert.equal(url.searchParams.get('name'), `eq.${TEST_NAME}`);
                if (fail === 'cleanup') return new Response(null, { status: 500 });
                student = false; return new Response(null, { status: 204 });
            }
            if (url.pathname === `/auth/v1/admin/users/${aid}` && options.method === 'DELETE') { user = null; return Response.json({}); }
            assert.fail('unexpected fixture operation');
        },
        startServer: async () => {
            if (fail === 'startup') throw new Error('startup');
            return {
                stop: async () => { stopped = true; }, notionCalls: () => reads,
                request: async (path, options = {}) => {
                    if (path === '/api/parent/auth') {
                        if (JSON.parse(options.body).pin !== pin) return Response.json({}, { status: 401 });
                        return Response.json({ studentId: TEST_STUDENT }, { headers: { 'set-cookie': 'session=fake; HttpOnly; SameSite=Lax' } });
                    }
                    if (!options.headers?.cookie || options.headers.cookie.endsWith('tampered') || !path.endsWith(encodeURIComponent(TEST_NAME))) return Response.json({}, { status: 403 });
                    reads++;
                    return Response.json({ totalFeedbacks: fail === 'leaked-private' ? 1 : 0 }, { headers: { 'cache-control': 'no-store' } });
                },
            };
        },
    };
}
test('complete private login flow always removes exact fake records', async () => {
    const mock = lab(); const result = await runParentIntegration(keys, mock);
    assert.equal(result.ok, true); assert.equal(result.cleanup, 'passed'); assert(mock.clean && mock.stopped);
    assert.equal(result.publicFeedbackVerified, false);
});
for (const fail of ['lost-auth-response', 'lost-student-response', 'startup', 'leaked-private']) {
    test(`failure ${fail} still recovers only this run`, async () => {
        const mock = lab(fail); const result = await runParentIntegration(keys, mock);
        assert.equal(result.ok, false); assert.equal(result.cleanup, 'passed'); assert(mock.clean);
        assert(!JSON.stringify(result).includes(keys.databaseKey));
    });
}
test('preflight rejection makes no writes', async () => {
    const mock = lab('preflight'); const result = await runParentIntegration(keys, mock);
    assert.equal(result.ok, false); assert.equal(mock.requests.length, 0);
});
test('cleanup error is never hidden and exposes only recovery IDs', async () => {
    const result = await runParentIntegration(keys, lab('cleanup'));
    assert.equal(result.ok, false); assert.equal(result.cleanup, 'failed'); assert.equal(result.recoveryAuthId, aid);
});
