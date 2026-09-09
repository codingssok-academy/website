// Actual fresh-test Storage check. No production connection, deployment or real data.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { startMaterialServer, sessionCookie } from './fresh-material-http-server.mjs';
const origin = 'https://opcdcuedhwyuyhzaubpu.supabase.co';
const bucket = 'growth-course-materials';
const run = randomUUID();
const course = `fake-material-${run}`;
const authIds = [];
const paths = [];
let key = '';
for await (const chunk of process.stdin) key += chunk;
key = key.trim();
assert(/^sb_secret_[A-Za-z0-9_-]{20,500}$/.test(key), 'Expected test key in stdin');
const fixture = 'C:/dev/codingssok-parent-preview-check/tmp/pdfs/fake-parent-feedback.pdf';
const bytes = readFileSync(fixture);
assert(bytes.subarray(0, 5).toString() === '%PDF-' && bytes.length < 10485760);
let calls = 0;
const guardedFetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    assert.equal(url.origin, origin, 'Only fresh-test origin allowed');
    assert(++calls <= 90, 'Request cap');
    const method = (init.method || 'GET').toUpperCase();
    if (url.pathname === '/rest/v1/profiles') assert(authIds.some(id => url.searchParams.get('id') === `eq.${id}`), 'Only newly created fake profiles');
    if (method === 'DELETE') {
        const authDelete = authIds.some(id => url.pathname === `/auth/v1/admin/users/${id}`);
        const metadataDelete = url.pathname === '/rest/v1/unit_materials' && url.searchParams.get('course_id') === `eq.${course}`;
        const studentDelete = url.pathname === '/rest/v1/students' && authIds.some(id => url.searchParams.get('auth_user_id') === `eq.${id}`);
        const objectDelete = url.pathname === `/storage/v1/object/${bucket}` && JSON.parse(init.body).prefixes.every(path => paths.includes(path));
        assert(authDelete || metadataDelete || studentDelete || objectDelete, 'Unsafe cleanup target');
    }
    assert(url.pathname.startsWith('/auth/v1/') || url.pathname === '/rest/v1/profiles' || url.pathname === '/rest/v1/rpc/codingssok_is_teacher_or_admin' || url.pathname === '/rest/v1/students' || url.pathname === '/rest/v1/unit_materials' || url.pathname.startsWith(`/storage/v1/object/${bucket}/`) || url.pathname === `/storage/v1/object/${bucket}` || url.pathname.startsWith(`/storage/v1/object/authenticated/${bucket}/`) || url.pathname.startsWith(`/storage/v1/object/public/${bucket}/`), 'Unexpected endpoint');
    return fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20000) });
};
const client = (apiKey = key) => createClient(origin, apiKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: guardedFetch } });
const admin = client();
async function ok(operation, label) {
    const { data, error } = await operation;
    if (error) throw new Error(`${label}: ${String(error.statusCode || error.status || error.code || '')} ${String(error.message || '').split(key).join('[REDACTED]').replace(/eyJ[A-Za-z0-9_.-]+/g, '[REDACTED]').slice(0, 180)}`);
    return data;
}
async function identity(role) {
    const email = `${role}-${run}@invalid.local`, password = randomUUID() + randomUUID();
    const created = await ok(admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { role }, user_metadata: { name: 'Fake Material Test', fake_verification_run: run } }), `create fake ${role}`);
    authIds.push(created.user.id);
    const profile = await ok(admin.from('profiles').select('role,approval_status').eq('id', created.user.id).single(), 'fake profile state');
    console.log(`FAKE_PROFILE: intended=${role}; role=${profile.role}; approval=${profile.approval_status}`);
    await ok(admin.from('profiles').update({ role, approval_status: 'approved' }).eq('id', created.user.id), 'configure generated fake role');
    if (role === 'student') await ok(admin.from('students').insert({ id: randomUUID(), auth_user_id: created.user.id, name: 'Fake Material Test', status: 'active' }), 'create fake student');
    assert(process.env.FRESH_TEST_PUBLISHABLE_KEY?.startsWith('sb_publishable_'), 'Publishable key required for user sessions');
    const sessionClient = client(process.env.FRESH_TEST_PUBLISHABLE_KEY);
    await ok(sessionClient.auth.signInWithPassword({ email, password }), `login fake ${role}`);
    return { db: sessionClient, id: created.user.id };
}
let failure = null;
let liveServer;
try {
    // Read only schema before any fake writes; wrong-project key fails here.
    await ok(admin.from('unit_materials').select('id').limit(0), 'test project schema preflight');
    const teacher = await identity('admin');
    const student = await identity('student');
    assert.equal(await ok(teacher.db.rpc('codingssok_is_teacher_or_admin'), 'staff role check'), true, 'Fake staff role not active');
    console.log('PASS: authenticated test administrator role confirmed');
    const filePath = `${teacher.id}/${randomUUID()}.pdf`; paths.push(filePath);
    const rejectedPath = `${student.id}/${randomUUID()}.pdf`; paths.push(rejectedPath);
    const denied = await student.db.storage.from(bucket).upload(rejectedPath, bytes, { contentType: 'application/pdf' });
    assert(denied.error, 'Student upload unexpectedly allowed: stop');
    console.log('PASS: student JWT cannot upload');
    await ok(teacher.db.storage.from(bucket).upload(filePath, bytes, { contentType: 'application/pdf', upsert: false }), 'staff PDF upload');
    await ok(teacher.db.from('unit_materials').insert({ course_id: course, unit_id: 'one', teacher_message: 'Fake shared lesson only', storage_path: filePath, original_name: 'fake-parent-feedback.pdf', mime_type: 'application/pdf', uploaded_by: teacher.id }), 'staff metadata write');
    const listed = await ok(student.db.from('unit_materials').select('storage_path').eq('course_id', course).single(), 'student metadata read');
    assert.equal(listed.storage_path, filePath);
    const downloaded = await ok(student.db.storage.from(bucket).download(filePath), 'student PDF download');
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes);
    console.log('PASS: actual private PDF uploaded and downloaded byte-for-byte by active student');
    const publicRead = await guardedFetch(`${origin}/storage/v1/object/public/${bucket}/${filePath}`);
    assert(!publicRead.ok, 'Private object unexpectedly public');
    console.log('PASS: unauthenticated public object URL denied');
    if (process.argv.includes('--http')) {
        liveServer = await startMaterialServer(process.env.FRESH_TEST_PUBLISHABLE_KEY);
        const query = '?' + new URLSearchParams({ course, unit: 'one' });
        const teacherCookie = await sessionCookie(teacher.db), studentCookie = await sessionCookie(student.db);
        const request = (suffix, cookie, options = {}) => fetch(liveServer.base + suffix, { ...options, headers: { cookie }, signal: AbortSignal.timeout(60000), redirect: 'error' });
        const form = new FormData(); form.set('course', course); form.set('unit', 'one'); form.set('message', 'Fake HTTP lesson');
        form.set('file', new Blob([bytes], { type: 'application/pdf' }), 'fake.pdf');
        assert.equal((await request('', studentCookie, { method: 'POST', body: form })).status, 403, 'Student API upload denied');
        const upload = await request('', teacherCookie, { method: 'POST', body: form });
        // Resolve run-owned file even if the following assertion fails.
        const metadata = await ok(admin.from('unit_materials').select('storage_path').eq('course_id', course).single(), 'HTTP upload cleanup locator');
        if (metadata.storage_path && !paths.includes(metadata.storage_path)) paths.push(metadata.storage_path);
        assert.equal(upload.status, 200, 'Staff HTTP multipart upload');
        const pdf = await request(query + '&file=1', studentCookie);
        assert.equal(pdf.status, 200, 'Student HTTP PDF read');
        assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), bytes);
        assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
        const messageOnly = new FormData();
        messageOnly.set('course', course); messageOnly.set('unit', 'one'); messageOnly.set('message', 'Fake revised guidance without replacing PDF');
        assert.equal((await request('', teacherCookie, { method: 'POST', body: messageOnly })).status, 200, 'Message-only save');
        const updated = await request(query, studentCookie);
        assert.equal(updated.status, 200);
        const updatedBody = await updated.json();
        assert.equal(updatedBody.material.message, 'Fake revised guidance without replacing PDF');
        assert.equal(updatedBody.material.hasFile, true);
        const retained = await ok(admin.from('unit_materials').select('storage_path').eq('course_id', course).single(), 'retained attachment check');
        assert.equal(retained.storage_path, metadata.storage_path, 'Message-only save must retain attachment path');
        const retainedPdf = await request(query + '&file=1', studentCookie);
        assert.equal(retainedPdf.status, 200);
        assert.deepEqual(Buffer.from(await retainedPdf.arrayBuffer()), bytes);
        console.log('LIVE_MESSAGE_ONLY_PASS: revised guidance visible to student; existing PDF path and bytes preserved');
        assert.equal((await request(query + '&file=1', '')).status, 401);
        console.log('LIVE_HTTP_PASS: multipart upload, student upload denial, PDF byte equality, no-cookie denial');
    }
    await ok(student.db.auth.signOut(), 'student logout');
    const loggedOut = await student.db.auth.getUser();
    assert(!loggedOut.data.user, 'Local student session remained after logout');
    console.log('PASS: SDK logout clears student session (not a browser-cookie test)');
} catch (error) {
    failure = error instanceof Error ? error.message : 'verification failed';
} finally {
    liveServer?.stop();
    // Only the run-owned metadata, file paths and auth IDs may be removed.
    try {
        await ok(admin.from('unit_materials').delete().eq('course_id', course), 'metadata cleanup');
        if (paths.length) await ok(admin.storage.from(bucket).remove(paths), 'file cleanup');
        for (const id of authIds) {
            await ok(admin.from('students').delete().eq('auth_user_id', id), 'student cleanup');
            await ok(admin.auth.admin.deleteUser(id), 'auth cleanup');
        }
        const rows = await ok(admin.from('unit_materials').select('id').eq('course_id', course), 'cleanup check');
        assert.equal(rows.length, 0);
        console.log('CLEANUP_PASS: run-owned metadata/files/accounts removed; unrelated data untouched');
    } catch { failure = 'Cleanup not confirmed; stop and inspect this fake run'; }
}
key = '';
if (failure) { console.log(`STOP: ${failure.replace(/sb_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]+/g, '[REDACTED]').slice(0, 200)}; run=${run}`); process.exitCode = 1; }
else console.log(`LIVE_STORAGE_PASS: run=${run}; requests=${calls}; no deployment`);
