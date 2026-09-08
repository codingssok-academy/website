import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { runConnectionSession } from '../fresh-parent-connection-session.mjs';

export const TEST_ORIGIN = 'https://opcdcuedhwyuyhzaubpu.supabase.co';
export const TEST_STUDENT = '11111111-1111-4111-8111-111111111111';
export const TEST_NAME = '가짜통합학생';

// All writes belong to one disposable run. The Notion reader remains read-only.
export async function runParentIntegration(keys, { fetcher = fetch, startServer, preflight = runConnectionSession, setVisibility } = {}) {
    const run = randomUUID();
    const email = `integration_${run}@codingssok.local`;
    const pin = String(randomInt(10000, 99999));
    let authId;
    let attempted = false;
    let studentAttempted = false;
    let server;
    let stage = 'preflight';
    let cleanup = 'not-needed';
    let passed = false;
    let requests = 0;
    let restoreNeeded = false;
    let visibilityRestored = true;
    let publicVerified = false;
    async function db(path, method = 'GET', body) {
        assert(path.startsWith('/auth/v1/admin/users') || path.startsWith('/rest/v1/'));
        assert(++requests <= 40);
        const response = await fetcher(TEST_ORIGIN + path, { method, redirect: 'error',
            headers: { apikey: keys.databaseKey, 'Content-Type': 'application/json', 'User-Agent': 'codingssok-server-integration/1.0' },
            signal: AbortSignal.timeout(10000), ...(body ? { body: JSON.stringify(body) } : {}) });
        assert(response.ok);
        const text = await response.text();
        return text ? JSON.parse(text) : null;
    }
    const users = async () => {
        const body = await db('/auth/v1/admin/users?page=1&per_page=10');
        assert(Array.isArray(body.users)); return body.users;
    };
    try {
        assert.equal(typeof startServer, 'function');
        assert((await preflight(keys, fetcher)).ok);
        assert.equal((await users()).length, 0);
        stage = 'create-fake-auth';
        attempted = true;
        const user = await db('/auth/v1/admin/users', 'POST', { email, password: randomUUID() + randomUUID(),
            email_confirm: true, app_metadata: { role: 'student' },
            user_metadata: { name: TEST_NAME, fake_verification_run: run } });
        authId = user.id || user.user?.id;
        assert(/^[a-f0-9-]{36}$/.test(authId || ''));
        stage = 'create-fake-student';
        studentAttempted = true;
        await db('/rest/v1/students', 'POST', { id: TEST_STUDENT, name: TEST_NAME, auth_user_id: authId,
            profile_id: authId, status: 'active', school: '가짜시험초', grade: '1학년', class: '공통기초반' });
        await db('/rest/v1/rpc/codingssok_issue_student_access_code', 'POST', {
            p_student_id: TEST_STUDENT, p_purpose: 'parent_access', p_code: pin });
        stage = 'local-server';
        server = await startServer(keys);
        const auth = code => server.request('/api/parent/auth', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: TEST_NAME, pin: code }) });
        const lookup = '/api/parent/lookup?name=' + encodeURIComponent(TEST_NAME);
        stage = 'no-session';
        assert.equal((await server.request(lookup)).status, 403);
        stage = 'wrong-pin';
        const wrong = await auth('00000'); assert.equal(wrong.status, 401); assert.equal(wrong.headers.get('set-cookie'), null);
        stage = 'real-login';
        const login = await auth(pin); assert.equal(login.status, 200);
        assert.equal((await login.json()).studentId, TEST_STUDENT);
        const header = login.headers.get('set-cookie');
        assert(header && /HttpOnly/i.test(header) && /SameSite=lax/i.test(header));
        const cookie = header.split(';')[0];
        stage = 'private-notion-feedback';
        const feedback = await server.request(lookup, { headers: { cookie } });
        assert.equal(feedback.status, 200); assert.equal(feedback.headers.get('cache-control'), 'no-store');
        assert.equal((await feedback.json()).totalFeedbacks, 0);
        // Prove the empty response actually went through Notion, not a local fallback.
        assert(server.notionCalls() > 0);
        stage = 'other-student';
        assert.equal((await server.request('/api/parent/lookup?name=' + encodeURIComponent('다른가짜학생'), { headers: { cookie } })).status, 403);
        stage = 'tampered-cookie';
        assert.equal((await server.request(lookup, { headers: { cookie: cookie + 'tampered' } })).status, 403);
        if (setVisibility) {
            stage = 'publish-fake-page';
            restoreNeeded = true;
            visibilityRestored = false;
            await setVisibility(true);
            stage = 'public-feedback';
            const published = await server.request(lookup, { headers: { cookie } });
            assert.equal(published.status, 200);
            assert.equal(published.headers.get('cache-control'), 'no-store');
            const body = await published.json();
            assert.equal(body.totalFeedbacks, 1);
            assert.equal(body.feedbacks.length, 1);
            const item = body.feedbacks[0];
            assert.equal(item.id.replaceAll('-', ''), '3d49bd0e91c9816199f7ccf8656477a2');
            assert.equal(item.contentLearned, '반복문으로 같은 동작을 세 번 실행하는 방법을 연습했습니다. 시험용 예시입니다.');
            assert.equal(item.homework, '반복 횟수를 바꾸고 결과가 어떻게 달라지는지 확인해 봅니다.');
            assert.equal(item.attitude, '예시 속 가짜학생은 오류 메시지를 읽고 다시 시도했습니다.');
            assert.equal(item.understanding, '반복 횟수와 실행 결과의 관계를 설명하는 연습을 했습니다.');
            assert.equal(item.notes, '이 문서는 연결 검증용 예시이며 실제 수업 평가가 아닙니다.');
            assert(!/TEST_INTERNAL_ONLY|내부 메모/.test(JSON.stringify(body)));
            stage = 'public-other-student';
            assert.equal((await server.request('/api/parent/lookup?name=' + encodeURIComponent('다른가짜학생'), { headers: { cookie } })).status, 403);
            stage = 'withdraw-fake-page';
            await setVisibility(false);
            visibilityRestored = true;
            restoreNeeded = false;
            const withdrawn = await server.request(lookup, { headers: { cookie } });
            assert.equal(withdrawn.status, 200);
            assert.equal(withdrawn.headers.get('cache-control'), 'no-store');
            assert.equal((await withdrawn.json()).totalFeedbacks, 0);
            publicVerified = true;
        }
        passed = true;
    } catch {
        passed = false;
    } finally {
        if (restoreNeeded) {
            try { await setVisibility(false); visibilityRestored = true; }
            catch { passed = false; visibilityRestored = false; }
        }
        try { await server?.stop(); } catch { passed = false; stage = 'server-stop'; }
        if (attempted) {
            cleanup = 'failed';
            try {
                const owned = (await users()).filter(user => user.email === email && user.user_metadata?.fake_verification_run === run);
                assert(owned.length <= 1);
                if (authId) assert.equal(owned[0]?.id, authId);
                else authId = owned[0]?.id;
                if (studentAttempted && authId) {
                    const filter = `?id=eq.${TEST_STUDENT}&auth_user_id=eq.${authId}&name=eq.${encodeURIComponent(TEST_NAME)}`;
                    await db('/rest/v1/students' + filter, 'DELETE');
                }
                if (authId) await db(`/auth/v1/admin/users/${authId}`, 'DELETE', { should_soft_delete: false });
                assert.equal((await users()).length, 0);
                assert((await preflight(keys, fetcher)).ok);
                cleanup = 'passed';
            } catch { passed = false; }
        }
    }
    return { ok: passed && cleanup === 'passed', stage, cleanup, run,
        recoveryStudentId: cleanup === 'failed' ? TEST_STUDENT : null,
        recoveryAuthId: cleanup === 'failed' ? authId ?? null : null,
        privateFeedbackOnly: !setVisibility, publicFeedbackVerified: publicVerified && passed && cleanup === 'passed',
        visibilityRestored, browserVerified: false };
}
