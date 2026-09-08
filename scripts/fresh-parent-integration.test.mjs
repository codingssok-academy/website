import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runParentIntegration, TEST_ORIGIN, TEST_STUDENT, TEST_NAME } from './lib/fresh-parent-integration.mjs';
const keys = { databaseKey: 'sb_secret_' + 'x'.repeat(30), notionKey: 'ntn_' + 'y'.repeat(30) };
const aid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function lab(fail = '', publicMode = false) {
    let user;
    let student = false;
    let pin;
    let stopped = false;
    let reads = 0;
    let checks = 0;
    let visible = false;
    const changes = [];
    const requests = [];
    return {
        requests, changes, get stopped() { return stopped; }, get clean() { return !user && !student && !visible; },
        ...(publicMode ? { setVisibility: async value => {
            changes.push(value);
            if (!value && fail === 'restore') throw new Error('cannot restore');
            visible = value;
            if (value && fail === 'lost-publish-response') throw new Error('lost');
        } } : {}),
        preflight: async () => ({ ok: ++checks === 1 ? fail !== 'preflight' : !student && !user && !visible }),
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
                    if (visible) return Response.json({ totalFeedbacks: 1, feedbacks: [{
                        id: '3d49bd0e-91c9-8161-99f7-ccf8656477a2',
                        contentLearned: '반복문으로 같은 동작을 세 번 실행하는 방법을 연습했습니다. 시험용 예시입니다.',
                        homework: '반복 횟수를 바꾸고 결과가 어떻게 달라지는지 확인해 봅니다.',
                        attitude: '예시 속 가짜학생은 오류 메시지를 읽고 다시 시도했습니다.',
                        understanding: '반복 횟수와 실행 결과의 관계를 설명하는 연습을 했습니다.',
                        notes: fail === 'internal-leak' ? 'TEST_INTERNAL_ONLY' : '이 문서는 연결 검증용 예시이며 실제 수업 평가가 아닙니다.',
                    }] }, { headers: { 'cache-control': 'no-store' } });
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
test('public record appears, internal memo excluded, withdrawal reuses same cookie', async () => {
    const mock = lab('', true); const result = await runParentIntegration(keys, mock);
    assert.equal(result.ok, true); assert.equal(result.publicFeedbackVerified, true);
    assert.deepEqual(mock.changes, [true, false]); assert(mock.clean);
});
for (const failure of ['internal-leak', 'lost-publish-response']) {
    test(`${failure} restores privacy before cleaning accounts`, async () => {
        const mock = lab(failure, true); const result = await runParentIntegration(keys, mock);
        assert.equal(result.ok, false); assert.equal(result.publicFeedbackVerified, false);
        assert.equal(result.visibilityRestored, true); assert.deepEqual(mock.changes, [true, false]); assert(mock.clean);
    });
}
test('failed privacy restore is explicitly reported, never silently passed', async () => {
    const mock = lab('restore', true); const result = await runParentIntegration(keys, mock);
    assert.equal(result.ok, false); assert.equal(result.visibilityRestored, false);
    assert.equal(result.publicFeedbackVerified, false);
});
