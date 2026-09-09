// Test project only; real Next signup/login HTTP, run-owned fake student only.
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const origin = 'https://opcdcuedhwyuyhzaubpu.supabase.co';
const id = randomUUID();
const name = '시험' + id.replaceAll('-', '').slice(0, 12);
let key = '';
for await (const chunk of process.stdin) key += chunk;
key = key.trim();
assert(/^sb_secret_[A-Za-z0-9_-]{20,500}$/.test(key), 'Test secret required on stdin');
const publishable = process.env.FRESH_TEST_PUBLISHABLE_KEY;
assert(publishable?.startsWith('sb_publishable_'));
for (const f of ['.env', '.env.local', '.env.development', '.env.development.local']) assert(!existsSync(f), 'Environment files refused');
let authId;
let calls = 0;
const admin = createClient(origin, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, options = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    assert.equal(url.origin, origin);
    assert(++calls < 50, 'Request cap');
    if (url.pathname === '/rest/v1/students' && options.method !== 'POST') assert.equal(url.searchParams.get('id'), `eq.${id}`);
    if (options.method === 'DELETE') assert(url.pathname === '/rest/v1/students' || (authId && url.pathname === `/auth/v1/admin/users/${authId}`), 'Unsafe delete');
    assert(url.pathname === '/rest/v1/students' || url.pathname === '/rest/v1/rpc/codingssok_issue_student_access_code' || (authId && url.pathname === `/auth/v1/admin/users/${authId}`), 'Unexpected endpoint');
    return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
} } });
async function ok(operation) { const { data, error } = await operation; if (error) throw new Error(`DB operation failed: ${error.code || error.status || 'unknown'}`); return data; }
let child;
let failure;
try {
    await ok(admin.from('students').insert({ id, name, status: 'active' }));
    await ok(admin.rpc('codingssok_issue_student_access_code', { p_student_id: id, p_purpose: 'parent_access', p_code: '58317' }));
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|VERCEL|AWS|GOOGLE|NEXT_PUBLIC/i.test(k)) delete env[k];
    Object.assign(env, { NODE_ENV: 'development', NEXT_DIST_DIR: '.next-material-live-test', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: origin, NEXT_PUBLIC_SUPABASE_ANON_KEY: publishable, SUPABASE_SERVICE_ROLE_KEY: key, SUPABASE_ACCESS_CODE_MODE: 'hashed', FRESH_MATERIAL_HTTP: 'test-only', NODE_OPTIONS: `--require="${resolve('scripts/fixtures/material-fresh-network-guard.cjs').replaceAll('\\', '/')}"` });
    child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3047'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.resume(); child.stderr.resume();
    process.once('exit', () => child?.kill());
    const base = 'http://127.0.0.1:3047';
    for (let i = 0; ; i++) {
        try { await fetch(base + '/api/parent/session', { signal: AbortSignal.timeout(10000) }); break; }
        catch { assert(i < 30 && child.exitCode === null, 'Startup failed'); await new Promise(r => setTimeout(r, 500)); }
    }
    async function post(path, body) {
        const response = await fetch(base + '/api/student/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
        return { status: response.status, body: await response.json() };
    }
    assert.equal((await post('signup', { name, parentCode: '00000', pin: '2468' })).status, 401);
    assert.equal((await ok(admin.from('students').select('auth_user_id').eq('id', id).single())).auth_user_id, null);
    console.log('PASS: wrong parent code rejected; no linked account');
    const signup = await post('signup', { name, parentCode: '58317', pin: '2468', school: '가짜시험학교', grade: '1' });
    const row = await ok(admin.from('students').select('auth_user_id,status').eq('id', id).single());
    authId = row.auth_user_id;
    assert.equal(signup.status, 200, 'Signup HTTP failure');
    assert.equal(signup.body.success, true);
    assert(authId && row.status === 'active');
    const login = await post('login', { name, pin: '2468' });
    assert.equal(login.status, 200, 'Login HTTP failure');
    assert.equal(login.body.student.id, id);
    assert.equal(login.body.student.auth_user_id, authId);
    assert.equal(login.body.accountRole, 'student');
    assert(login.body.session.access_token && login.body.session.refresh_token);
    console.log('PASS: real HTTP signup -> login -> matching student session');
    // Exercise the browser's restricted student role, not the admin key.
    const courseId = `fake-progress-${id}`;
    const learner = createClient(origin, publishable, {
        accessToken: async () => login.body.session.access_token,
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: (input, options = {}) => {
            const url = new URL(typeof input === 'string' ? input : input.url ?? input);
            assert.equal(url.origin, origin);
            assert.equal(url.pathname, '/rest/v1/user_course_progress');
            assert(['GET', 'POST', 'PATCH'].includes(options.method || 'GET'));
            if (options.method !== 'POST') {
                assert.equal(url.searchParams.get('user_id'), `eq.${authId}`);
                assert.equal(url.searchParams.get('course_id'), `eq.${courseId}`);
            } else {
                const payload = JSON.parse(options.body);
                assert.equal(payload.user_id, authId);
                assert.equal(payload.course_id, courseId);
            }
            assert(++calls < 50, 'Request cap');
            return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
        } },
    });
    const updateProgress = payload => learner.from('user_course_progress').update(payload)
        .eq('user_id', authId).eq('course_id', courseId).select('course_id');
    assert.deepEqual(await ok(updateProgress({ completed_lessons: ['fake-one'], progress: 25 })), []);
    await ok(learner.from('user_course_progress').insert({
        user_id: authId, course_id: courseId, completed_lessons: ['fake-one'], progress: 25,
    }));
    assert.equal((await ok(updateProgress({ completed_lessons: ['fake-one', 'fake-two'], progress: 50 }))).length, 1);
    const savedProgress = await ok(learner.from('user_course_progress')
        .select('completed_lessons,progress,updated_at').eq('user_id', authId).eq('course_id', courseId).single());
    assert.deepEqual(savedProgress.completed_lessons, ['fake-one', 'fake-two']);
    assert.equal(savedProgress.progress, 50);
    assert(Number.isFinite(Date.parse(savedProgress.updated_at)));
    console.log('PASS: student-role progress insert -> update -> reload, server timestamp retained');
    assert.equal((await post('login', { name, pin: '0000' })).status, 401);
    await ok(admin.from('students').update({ status: 'deactivated' }).eq('id', id));
    const disabled = await post('login', { name, pin: '2468' });
    assert([401, 403].includes(disabled.status));
    assert(!disabled.body.session);
    console.log('PASS: wrong PIN and deactivated student denied');
} catch (error) { failure = error.message; }
finally {
    child?.kill();
    try {
        const owned = await ok(admin.from('students').select('auth_user_id').eq('id', id).maybeSingle());
        authId ||= owned?.auth_user_id;
        await ok(admin.from('students').delete().eq('id', id));
        if (authId) await ok(admin.auth.admin.deleteUser(authId));
        assert.equal((await ok(admin.from('students').select('id').eq('id', id))).length, 0);
        console.log('CLEANUP PASS: run-owned fake student and linked auth account removed');
    } catch { failure = 'Cleanup not confirmed'; }
}
key = '';
if (failure) { console.log(`STOP: ${failure.replace(/sb_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]+/g, '[REDACTED]').slice(0, 140)}; fake student=${id}`); process.exitCode = 1; }
else console.log(`LIVE SIGNUP LOGIN PASS: fake student=${id}; no deployment`);
