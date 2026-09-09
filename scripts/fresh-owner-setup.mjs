// Explicitly authorized one-time owner creation. No password or key is written to disk.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
const origin = 'https://opcdcuedhwyuyhzaubpu.supabase.co';
const local = 'http://127.0.0.1:3051';
const csrf = randomUUID();
let key = '';
for await (const chunk of process.stdin) key += chunk;
key = key.trim();
assert(/^sb_secret_[A-Za-z0-9_-]{20,500}$/.test(key));
const publishable = process.env.FRESH_TEST_PUBLISHABLE_KEY;
assert(publishable?.startsWith('sb_publishable_'));
let calls = 0;
const client = apiKey => createClient(origin, apiKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    assert.equal(url.origin, origin);
    assert(++calls <= 40, 'Request limit');
    return fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) });
} } });
const admin = client(key);
async function ok(op) { const { data, error } = await op; if (error) throw Error('Database operation failed'); return data; }
// Check only the designated name, never change an existing account.
assert.equal((await ok(admin.from('students').select('id').eq('name', '장민'))).length, 0, 'Existing student: stop');
assert.equal((await ok(admin.from('profiles').select('id').or('name.eq.장민,display_name.eq.장민'))).length, 0, 'Existing profile: stop');
let busy = false;
let finished = false;
let blocked = false;
const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    res.setHeader('Referrer-Policy', 'same-origin');
    if (req.headers.host !== '127.0.0.1:3051') { res.writeHead(403).end(); return; }
    const page = text => `<!doctype html><html lang="ko"><meta name="viewport" content="width=device-width,initial-scale=1"><title>코딩쏙 관리자 설정</title><style>body{font:16px sans-serif;background:#f1f5f9;color:#172554;margin:0;padding:24px}main{max-width:440px;margin:40px auto;background:white;padding:28px;border-radius:16px}input,button{box-sizing:border-box;width:100%;min-height:48px;font-size:18px;margin:10px 0;padding:10px}button{background:#2563eb;color:white;border:0;border-radius:8px}p{line-height:1.6}</style><main>${text}</main></html>`;
    if (req.method === 'GET' && req.url === '/') {
        res.end(page(finished ? '<h1>설정 완료</h1><p>장민 관리자 계정을 만들고 권한 확인을 마쳤습니다. 비밀번호는 화면에 표시하지 않습니다.</p><p>홈페이지 운영 전환은 아직 별도 단계입니다.</p>' : blocked ? '<h1>설정 중단</h1><p>오류가 발생했습니다. 다시 제출하지 말고 담당 도우미에게 알려주세요.</p>' : `<h1>장민 관리자 설정</h1><p>새 DB 전용입니다. 사용할 숫자 4자리 비밀번호를 직접 입력해주세요. 기존 계정은 변경하지 않습니다.</p><form method="post" action="/setup"><input type="hidden" name="csrf" value="${csrf}"><label>새 비밀번호<input type="password" name="pin" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="new-password" required></label><label>비밀번호 확인<input type="password" name="confirm" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="new-password" required></label><button>관리자 계정 설정</button></form><p>비밀번호를 채팅에 보내지 마세요.</p>`)); return;
    }
    if (req.method !== 'POST' || req.url !== '/setup' || req.headers.origin !== local || busy || finished || blocked) { res.writeHead(403).end(); return; }
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 1024) { res.writeHead(413).end(); return; } }
    const form = new URLSearchParams(body);
    let pin = form.get('pin') || '';
    if (form.get('csrf') !== csrf || !/^\d{4}$/.test(pin) || pin !== form.get('confirm')) { res.writeHead(400).end(page('<h1>입력 확인</h1><p>숫자 4자리를 동일하게 입력해주세요.</p><a href="/">다시 입력</a>')); return; }
    busy = true;
    const studentId = randomUUID();
    let authId;
    let studentCreated = false;
    try {
        // Fresh name check immediately before creation; never overwrite duplicates.
        assert.equal((await ok(admin.from('students').select('id').eq('name', '장민'))).length, 0);
        await ok(admin.from('students').insert({ id: studentId, name: '장민', status: 'pending', class: 'admin' }));
        studentCreated = true;
        const email = `student_${studentId}@codingssok.local`;
        const password = `cs_student_${studentId.replaceAll('-', '')}_${pin}`;
        const created = await ok(admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: '장민' } }));
        authId = created.user.id;
        await ok(admin.from('profiles').update({ role: 'admin', approval_status: 'approved', name: '장민', display_name: '장민' }).eq('id', authId));
        await ok(admin.from('students').update({ auth_user_id: authId, profile_id: authId, status: 'active' }).eq('id', studentId));
        await ok(admin.rpc('codingssok_issue_student_access_code', { p_student_id: studentId, p_purpose: 'student_login', p_code: pin }));
        const session = client(publishable);
        await ok(session.auth.signInWithPassword({ email, password }));
        assert.equal(await ok(session.rpc('codingssok_is_admin')), true);
        await ok(session.auth.signOut());
        finished = true;
        console.log('OWNER_SETUP_PASS: designated owner created; authenticated administrator role verified; no deployment');
    } catch {
        blocked = true;
        try {
            if (studentCreated) await ok(admin.from('students').delete().eq('id', studentId));
            if (authId) await ok(admin.auth.admin.deleteUser(authId));
            console.log('OWNER_SETUP_STOP: operation failed; newly created records rolled back');
        } catch { console.log('OWNER_SETUP_STOP: cleanup requires checking; no retry'); }
    } finally { pin = ''; body = ''; busy = false; }
    res.writeHead(303, { Location: '/' }).end();
});
server.listen(3051, '127.0.0.1', () => console.log('Owner setup ready: http://127.0.0.1:3051 (expires in 15 minutes)'));
setTimeout(() => { key = ''; server.close(); process.exit(0); }, 15 * 60 * 1000);
