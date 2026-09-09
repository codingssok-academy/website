// Test project only; real Next signup/login HTTP, run-owned fake student only.
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';

const origin = 'https://opcdcuedhwyuyhzaubpu.supabase.co';
const id = randomUUID();
// The parent dashboard accepts names of at most ten characters.
const name = '시험' + id.replaceAll('-', '').slice(0, 8);
const otherName = '타인' + id.replaceAll('-', '').slice(-8);
let key = '';
for await (const chunk of process.stdin) key += chunk;
key = key.trim();
assert(/^sb_secret_[A-Za-z0-9_-]{20,500}$/.test(key), 'Test secret required on stdin');
const publishable = process.env.FRESH_TEST_PUBLISHABLE_KEY;
assert(publishable?.startsWith('sb_publishable_'));
for (const f of ['.env', '.env.local', '.env.development', '.env.development.local']) assert(!existsSync(f), 'Environment files refused');
let authId;
let teacherId;
const teacherEmail = `fake-native-${id}@example.invalid`;
const teacherPassword = randomUUID() + randomUUID();
let calls = 0;
const admin = createClient(origin, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, options = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    assert.equal(url.origin, origin);
    assert(++calls < 80, 'Request cap');
    if (url.pathname === '/rest/v1/students' && options.method !== 'POST') assert.equal(url.searchParams.get('id'), `eq.${id}`);
    const ownedAuthPath = [authId, teacherId].filter(Boolean).some(value => url.pathname === `/auth/v1/admin/users/${value}`);
    if (options.method === 'DELETE') assert(url.pathname === '/rest/v1/students' || ownedAuthPath, 'Unsafe delete');
    if (url.pathname === '/auth/v1/admin/users') {
        assert.equal(options.method, 'POST');
        const payload = JSON.parse(options.body);
        assert.equal(payload.email, teacherEmail);
        assert.equal(payload.app_metadata.role, 'teacher');
    }
    if (url.pathname === '/rest/v1/teacher_student_assignments') {
        assert.equal(options.method, 'POST');
        const payload = JSON.parse(options.body);
        assert.equal(payload.student_id, id);
        assert.equal(payload.teacher_id, teacherId);
    }
    if (url.pathname === '/rest/v1/profiles') {
        assert(teacherId);
        assert.equal(url.searchParams.get('id'), `eq.${teacherId}`);
        assert(['GET', 'PATCH'].includes(options.method || 'GET'));
        if (options.method === 'PATCH') assert.deepEqual(JSON.parse(options.body), { role: 'teacher', approval_status: 'approved' });
    }
    assert(url.pathname === '/rest/v1/students' || url.pathname === '/rest/v1/rpc/codingssok_issue_student_access_code'
        || url.pathname === '/auth/v1/admin/users' || url.pathname === '/rest/v1/teacher_student_assignments' || url.pathname === '/rest/v1/profiles'
        || ownedAuthPath, 'Unexpected endpoint');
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
    Object.assign(env, { NODE_ENV: 'development', NEXT_DIST_DIR: '.next-material-live-test', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: origin, NEXT_PUBLIC_SUPABASE_ANON_KEY: publishable, SUPABASE_SERVICE_ROLE_KEY: key, SUPABASE_ACCESS_CODE_MODE: 'hashed', PARENT_SESSION_SECRET: `fake-parent-test-${randomUUID()}`, FRESH_MATERIAL_HTTP: 'test-only', NODE_OPTIONS: `--require="${resolve('scripts/fixtures/material-fresh-network-guard.cjs').replaceAll('\\', '/')}"` });
    child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3047'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.resume(); child.stderr.resume();
    process.once('exit', () => child?.kill());
    const base = 'http://127.0.0.1:3047';
    for (let i = 0; ; i++) {
        try { await fetch(base + '/api/parent/session', { signal: AbortSignal.timeout(10000) }); break; }
        catch { assert(i < 30 && child.exitCode === null, 'Startup failed'); await new Promise(r => setTimeout(r, 500)); }
    }
    let httpCalls = 0;
    const homeworkIds = new Set();
    async function http(path, { method = 'GET', body, cookie } = {}) {
        const url = new URL(path, base);
        assert.equal(url.origin, base);
        assert(++httpCalls < 80, 'HTTP request cap');
        assert(['/api/student/signup', '/api/student/login', '/api/parent/auth', '/api/parent/v2/dashboard', '/api/parent/lookup', '/api/teacher/growth-management', '/api/xp', '/api/homework', '/api/homework/complete'].includes(url.pathname), 'Unexpected HTTP endpoint');
        if (['/api/parent/v2/dashboard', '/api/parent/lookup'].includes(url.pathname)) {
            assert.equal(method, 'GET');
            assert([name, otherName].includes(url.searchParams.get('name')), 'Unexpected child lookup');
        } else if (url.pathname === '/api/teacher/growth-management') {
            assert(['POST', 'PATCH'].includes(method));
            assert.equal(body.studentId, id);
        } else if (url.pathname.startsWith('/api/homework')) {
            assert(['GET', 'POST', 'PATCH'].includes(method));
            if (method === 'POST' && url.pathname === '/api/homework') {
                assert.equal(body.student_id, id);
                assert.equal(body.student_name, name);
                assert(body.title.startsWith('가짜 숙제'));
            } else if (method !== 'GET') {
                assert(homeworkIds.has(body.id || body.ref), 'Only run-owned homework can be updated');
            }
        } else assert.equal(method, 'POST');
        const response = await fetch(url, {
            method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(60000),
        });
        return { status: response.status, body: await response.json(), headers: response.headers };
    }
    const post = (path, body) => http('/api/student/' + path, { method: 'POST', body });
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

    // Real parent authentication and its signed cookie, not a forged test session.
    const parentAuth = await http('/api/parent/auth', { method: 'POST', body: { name, pin: '58317' } });
    assert.equal(parentAuth.status, 200, 'Parent auth HTTP failure');
    assert.equal(parentAuth.body.success, true);
    assert.equal(parentAuth.body.studentId, id);
    const parentCookie = parentAuth.headers.getSetCookie()
        .find(value => value.startsWith('codingssok_parent_session='))?.split(';')[0];
    assert(parentCookie, 'Parent session cookie missing');
    const dashboardPath = '/api/parent/v2/dashboard?name=' + encodeURIComponent(name);
    const initialDashboard = await http(dashboardPath, { cookie: parentCookie });
    assert.equal(initialDashboard.status, 200, 'Parent dashboard HTTP failure');
    assert.equal(initialDashboard.headers.get('cache-control'), 'no-store');
    assert.equal(initialDashboard.body.learningAccountLinked, true);
    assert.equal(initialDashboard.body.student.id, authId);
    assert.deepEqual(initialDashboard.body.courses, [{
        courseId, progress: 50, completedLessonsCount: 2, isCompleted: false, updatedAt: savedProgress.updated_at,
    }]);
    assert.equal(initialDashboard.body.activity.scope, 'last_30_days');
    assert.equal(initialDashboard.body.activity.timeZone, 'Asia/Seoul');
    console.log('PASS: parent auth -> dashboard sees the same saved course progress');

    // Use the installed SSR client's real cookie encoding for the student's login tokens.
    const studentCookies = new Map();
    const cookieClient = createServerClient(origin, publishable, {
        cookies: {
            getAll: () => [...studentCookies].map(([name, value]) => ({ name, value })),
            setAll: values => { for (const value of values) studentCookies.set(value.name, value.value); },
        },
        global: { fetch: (input, options = {}) => {
            const url = new URL(typeof input === 'string' ? input : input.url ?? input);
            assert.equal(url.origin, origin);
            assert.equal(url.pathname, '/auth/v1/user');
            assert.equal(options.method || 'GET', 'GET');
            assert(new Headers(options.headers).get('authorization') === `Bearer ${login.body.session.access_token}`, 'Unexpected learner session');
            assert(++calls < 50, 'Request cap');
            return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
        } },
    });
    const installedSession = await cookieClient.auth.setSession(login.body.session);
    assert(!installedSession.error && installedSession.data.user?.id === authId, 'Student cookie session failed');
    const studentCookie = [...studentCookies].map(([cookieName, value]) => `${cookieName}=${value}`).join('; ');
    assert(studentCookie, 'Student session cookie missing');
    const xpBody = { action: 'award', type: 'lesson_view', item_id: `fake-roundtrip:${id}` };
    const xp = await http('/api/xp', { method: 'POST', body: xpBody, cookie: studentCookie });
    assert.equal(xp.status, 200, 'XP award HTTP failure');
    assert.equal(xp.body.delta, 10);
    assert.equal(xp.body.duplicate, false);
    const duplicate = await http('/api/xp', { method: 'POST', body: xpBody, cookie: studentCookie });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.delta, 0);
    assert.equal(duplicate.body.duplicate, true);
    const refreshedDashboard = await http(dashboardPath, { cookie: parentCookie });
    assert.equal(refreshedDashboard.status, 200);
    assert.equal(refreshedDashboard.body.xp.total, xp.body.xp);
    assert.equal(refreshedDashboard.body.student.totalXp, initialDashboard.body.student.totalXp + 10);
    assert.equal(refreshedDashboard.body.student.level, xp.body.level);
    assert.deepEqual(refreshedDashboard.body.courses, initialDashboard.body.courses);
    console.log('PASS: student XP HTTP award -> duplicate blocked -> parent XP and level match');

    assert.equal((await http(dashboardPath)).status, 403, 'Parent dashboard must require a session');
    const otherChild = await http('/api/parent/v2/dashboard?name=' + encodeURIComponent(otherName), { cookie: parentCookie });
    assert.equal(otherChild.status, 403, 'Other child request must be rejected');
    assert(!otherChild.body.student && !otherChild.body.courses, 'Other child data must not be returned');
    console.log('PASS: unsigned and other-child dashboard requests denied without creating another student');

    // A separate, run-owned teacher exercises the real RLS/RPC writer. No real
    // administrator login, server-key write to growth records, or Notion access.
    const teacher = await ok(admin.auth.admin.createUser({
        email: teacherEmail, password: teacherPassword, email_confirm: true,
        app_metadata: { role: 'teacher' }, user_metadata: { name: '가짜피드백교사' },
    }));
    teacherId = teacher.user.id;
    const teacherProfile = await ok(admin.from('profiles').select('role,approval_status').eq('id', teacherId).single());
    console.log(`Fake teacher provisioning: initial role=${teacherProfile.role}, status=${teacherProfile.approval_status}`);
    // Provision the run-owned teacher explicitly, as the owner-setup flow does.
    // The real teacher writer below still runs with an authenticated user token.
    await ok(admin.from('profiles').update({ role: 'teacher', approval_status: 'approved' }).eq('id', teacherId));
    await ok(admin.from('teacher_student_assignments').insert({ teacher_id: teacherId, student_id: id, status: 'active' }));
    const teacherCookies = new Map();
    const teacherClient = createServerClient(origin, publishable, {
        auth: { autoRefreshToken: false },
        cookies: {
            getAll: () => [...teacherCookies].map(([name, value]) => ({ name, value })),
            setAll: values => { for (const value of values) teacherCookies.set(value.name, value.value); },
        },
        global: { fetch: (input, options = {}) => {
            const url = new URL(typeof input === 'string' ? input : input.url ?? input);
            assert.equal(url.origin, origin);
            assert.equal(url.pathname, '/auth/v1/token');
            assert.equal(url.searchParams.get('grant_type'), 'password');
            assert.equal(options.method, 'POST');
            assert.equal(JSON.parse(options.body).email, teacherEmail);
            assert(++calls < 80, 'Request cap');
            return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
        } },
    });
    const teacherSession = await teacherClient.auth.signInWithPassword({ email: teacherEmail, password: teacherPassword });
    assert(!teacherSession.error && teacherSession.data.user?.id === teacherId, 'Fake teacher login failed');
    const teacherCookie = [...teacherCookies].map(([key, value]) => `${key}=${value}`).join('; ');
    assert(teacherCookie);
    const feedbackBody = {
        studentId: id, currentClass: '가짜시험반', classProgress: '가짜 반복문 수업',
        strengths: '가짜 잘한 점', currentGoal: '가짜 다음 수업 목표',
        parentFeedbackDraft: '가짜 학부모 전달 내용', teacherMemo: `PRIVATE-ONLY-${id}`,
        weaknesses: `INTERNAL-IMPROVEMENT-${id}`, autoSave: true,
    };
    const draft = await http('/api/teacher/growth-management', { method: 'POST', cookie: teacherCookie, body: feedbackBody });
    assert.equal(draft.status, 200, 'Teacher draft HTTP failure');
    assert.equal(draft.body.success, true);
    const entryId = draft.body.record?.id;
    assert(entryId);
    const feedbackPath = '/api/parent/lookup?name=' + encodeURIComponent(name);
    const hiddenDraft = await http(feedbackPath, { cookie: parentCookie });
    assert.equal(hiddenDraft.status, 200);
    assert.equal(hiddenDraft.body.found, false, 'Draft leaked to parent');
    const publish = await http('/api/teacher/growth-management', { method: 'PATCH', cookie: teacherCookie,
        body: { ...feedbackBody, entryId, autoSave: false, recordStatus: '완료' } });
    assert.equal(publish.status, 200, 'Teacher publish HTTP failure');
    const visible = await http(feedbackPath, { cookie: parentCookie });
    assert.equal(visible.status, 200);
    assert.equal(visible.headers.get('cache-control'), 'no-store');
    assert.equal(visible.body.found, true);
    assert.equal(visible.body.feedbacks.length, 1);
    assert.equal(visible.body.feedbacks[0].id, entryId);
    const publicBody = JSON.stringify(visible.body);
    assert(publicBody.includes(feedbackBody.classProgress));
    assert(publicBody.includes(feedbackBody.parentFeedbackDraft));
    assert(!publicBody.includes(feedbackBody.teacherMemo));
    assert(!publicBody.includes(feedbackBody.weaknesses));
    assert.equal((await http(feedbackPath)).status, 403);
    assert.equal((await http('/api/parent/lookup?name=' + encodeURIComponent(otherName), { cookie: parentCookie })).status, 403);
    const unpublish = await http('/api/teacher/growth-management', { method: 'PATCH', cookie: teacherCookie,
        body: { ...feedbackBody, entryId, recordStatus: '초안' } });
    assert.equal(unpublish.status, 200, 'Teacher unpublish HTTP failure');
    const withdrawn = await http(feedbackPath, { cookie: parentCookie });
    assert.equal(withdrawn.status, 200);
    assert.equal(withdrawn.body.found, false, 'Withdrawn feedback leaked to parent');
    console.log('PASS: teacher HTTP draft -> publish -> parent feedback -> unpublish; private notes and other-child access blocked; no Notion');

    const homeworkBody = {
        student_id: id, student_name: name, title: `가짜 숙제 ${id}`,
        description: '가짜 숙제 연결 시험 — 실제 과제가 아닙니다.',
        content_type: 'text', due_date: '2026-09-30',
    };
    assert.equal((await http('/api/homework')).status, 401, 'Unsigned homework list must be denied');
    assert.equal((await http('/api/homework', { method: 'POST', cookie: studentCookie, body: homeworkBody })).status, 403, 'Student cannot assign homework');
    const assigned = await http('/api/homework', { method: 'POST', cookie: teacherCookie, body: homeworkBody });
    assert.equal(assigned.status, 200, 'Teacher homework assignment failed');
    const homeworkId = assigned.body.homework?.id;
    assert(homeworkId);
    homeworkIds.add(homeworkId);
    const homeworkPath = '/api/homework?student_name=' + encodeURIComponent(name);
    const listed = await http(homeworkPath, { cookie: studentCookie });
    assert.equal(listed.status, 200, 'Student homework list failed');
    assert.equal(listed.headers.get('cache-control'), 'no-store');
    assert.equal(listed.body.homeworks.length, 1);
    assert.equal(listed.body.homeworks[0].id, homeworkId);
    assert.equal(listed.body.homeworks[0].student_id, id);
    assert.equal(listed.body.homeworks[0].status, 'pending');
    const spoof = await http('/api/homework?student_name=' + encodeURIComponent(otherName), { cookie: studentCookie });
    assert([403, 404].includes(spoof.status), 'Foreign name selector must not disclose homework');
    assert.equal((await http('/api/homework', { method: 'PATCH', cookie: studentCookie, body: { id: homeworkId, status: 'overdue' } })).status, 403, 'Student cannot set overdue');
    const completeBody = { id: homeworkId, status: 'completed' };
    const completed = await http('/api/homework', { method: 'PATCH', cookie: studentCookie, body: completeBody });
    assert.equal(completed.status, 200, 'Student homework completion failed');
    assert.equal(completed.body.success, true);
    const completionAgain = await http('/api/homework', { method: 'PATCH', cookie: studentCookie, body: completeBody });
    assert.equal(completionAgain.status, 200, 'Repeated completion must be safe');
    const checkedByTeacher = await http(homeworkPath, { cookie: teacherCookie });
    assert.equal(checkedByTeacher.status, 200);
    assert.equal(checkedByTeacher.body.homeworks[0].status, 'completed');
    const firstCompletedAt = checkedByTeacher.body.homeworks[0].completed_at;
    assert(Number.isFinite(Date.parse(firstCompletedAt)));
    const auditPath = '/api/homework/complete?student_name=' + encodeURIComponent(name);
    const completionRefs = await http(auditPath, { cookie: teacherCookie });
    assert.equal(completionRefs.status, 200);
    assert.deepEqual(completionRefs.body.refs, [homeworkId]);
    const reopened = await http('/api/homework', { method: 'PATCH', cookie: teacherCookie, body: { id: homeworkId, status: 'pending' } });
    assert.equal(reopened.status, 200, 'Teacher homework reopen failed');
    const reset = await http(homeworkPath, { cookie: studentCookie });
    assert.equal(reset.body.homeworks[0].status, 'pending');
    assert.equal(reset.body.homeworks[0].completed_at, null);
    assert.deepEqual((await http(auditPath, { cookie: teacherCookie })).body.refs, []);
    const teacherComplete = await http('/api/homework/complete', { method: 'POST', cookie: teacherCookie, body: { ref: homeworkId, student_name: name } });
    assert.equal(teacherComplete.status, 200, 'Teacher completion compatibility endpoint failed');
    assert.equal((await http(homeworkPath, { cookie: studentCookie })).body.homeworks[0].status, 'completed');
    console.log('PASS: teacher assigns native homework -> student reloads/completes -> teacher sees completion -> reopen clears audit -> teacher completes; spoof and role misuse denied');

    assert.equal((await post('login', { name, pin: '0000' })).status, 401);
    await ok(admin.from('students').update({ status: 'deactivated' }).eq('id', id));
    const disabled = await post('login', { name, pin: '2468' });
    assert([401, 403].includes(disabled.status));
    assert(!disabled.body.session);
    assert.equal((await http(dashboardPath, { cookie: parentCookie })).status, 403, 'Deactivated child must leave parent dashboard inaccessible');
    assert.equal((await http(homeworkPath, { cookie: studentCookie })).status, 403, 'Deactivated student cannot read homework');
    assert.equal((await http('/api/homework', { method: 'PATCH', cookie: studentCookie, body: completeBody })).status, 403, 'Deactivated student cannot complete homework');
    console.log('PASS: wrong PIN and deactivated student denied');
} catch (error) { failure = error.message; }
finally {
    child?.kill();
    try {
        const owned = await ok(admin.from('students').select('auth_user_id').eq('id', id).maybeSingle());
        authId ||= owned?.auth_user_id;
        await ok(admin.from('students').delete().eq('id', id));
        if (authId) {
            await ok(admin.auth.admin.deleteUser(authId));
            const removedAuth = await admin.auth.admin.getUserById(authId);
            assert(!removedAuth.data.user && removedAuth.error?.status === 404, 'Auth cleanup not confirmed');
        }
        if (teacherId) {
            await ok(admin.auth.admin.deleteUser(teacherId));
            const removedTeacher = await admin.auth.admin.getUserById(teacherId);
            assert(!removedTeacher.data.user && removedTeacher.error?.status === 404, 'Teacher cleanup not confirmed');
        }
        assert.equal((await ok(admin.from('students').select('id').eq('id', id))).length, 0);
        console.log('CLEANUP PASS: run-owned fake student and student/teacher auth accounts removed');
    } catch { failure = 'Cleanup not confirmed'; }
}
key = '';
if (failure) { console.log(`STOP: ${failure.replace(/sb_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]+/g, '[REDACTED]').slice(0, 140)}; fake student=${id}`); process.exitCode = 1; }
else console.log(`LIVE SIGNUP LOGIN PASS: fake student=${id}; no deployment`);
