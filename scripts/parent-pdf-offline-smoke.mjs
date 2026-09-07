// Loopback-only harness for the actual built Next.js PDF route and parent page.
// All Supabase/Notion/file upstream responses are fake. Never deploy this harness.
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixture = resolve(process.argv[2] || 'missing-fake-pdf');
assert(fixture.endsWith('fake-parent-feedback.pdf') && existsSync(fixture), 'Named fake PDF required');
assert(existsSync(resolve(root, '.next/BUILD_ID')), 'Run the offline build first');
for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    assert(!existsSync(resolve(root, name)), 'Refusing environment files for offline check');
}
const env = { ...process.env };
for (const name of Object.keys(env)) {
    if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|UPSTASH|SENTRY|KAKAO|VAPID|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|GITHUB|^GH_|VERCEL|NETLIFY|^AWS_|SMTP|MAIL|AZURE|GOOGLE|^GCP_|^NEXT_PUBLIC/i.test(name)) delete env[name];
}
const secret = 'fake-local-pdf-viewer-only-never-deploy';
Object.assign(env, { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-publishable-key-for-offline-responsive-build-only',
    SUPABASE_SERVICE_ROLE_KEY: 'fake-local-service-key', SUPABASE_ACCESS_CODE_MODE: 'hashed',
    PARENT_SESSION_SECRET: secret, GROWTH_NOTION_API_KEY: 'fake-local-notion-key',
    GROWTH_NOTION_FEEDBACK_DB_ID: '11111111-1111-4111-8111-111111111111',
    FRESH_PDF_LAB: 'offline-only', FRESH_PDF_FIXTURE: fixture,
    NODE_OPTIONS: `--require="${resolve(root, 'scripts/fixtures/parent-pdf-offline-preload.cjs').replaceAll('\\', '/')}"`,
});
const base = 'http://127.0.0.1:3037';
const origin = 'http://127.0.0.1:3038';
const pdfPath = '/api/parent/feedback-pdf?' + new URLSearchParams({ name: '가짜학생',
    pageId: '33333333-3333-4333-8333-333333333333', blockId: '44444444-4444-4444-8444-444444444444' });
const payload = Buffer.from(JSON.stringify({ studentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    studentNames: ['가짜학생'], parentName: '', issuedAt: Date.now(), expiresAt: Date.now() + 60 * 60_000 })).toString('base64url');
const cookie = 'codingssok_parent_session=' + payload + '.' + createHmac('sha256', secret).update(payload).digest('base64url');
const child = spawn(process.execPath, [resolve(root, 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', '3037'],
    { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
child.stdout.on('data', chunk => process.stdout.write(chunk));
child.stderr.on('data', chunk => process.stderr.write(chunk));
let server;
function stop() { server?.close(); child.kill(); }
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });
process.on('exit', () => child.kill());
async function publication(value) {
    await new Promise((resolveUpdate, reject) => {
        const timer = setTimeout(() => { child.off('message', listener); reject(new Error('Fixture IPC timeout')); }, 3000);
        function listener(message) {
            if (message?.type === 'pdf-fixture-updated' && message.value === value) {
                clearTimeout(timer); child.off('message', listener); resolveUpdate();
            }
        }
        child.on('message', listener); child.send({ type: 'pdf-fixture-publication', value });
    });
}
const request = (path, authenticated = true) => fetch(base + path, { headers: authenticated ? { cookie } : {}, redirect: 'manual' });
try {
    for (let attempt = 0; ; attempt++) {
        try { await fetch(base + '/api/proxy-pdf'); break; } catch {
            if (attempt >= 30 || child.exitCode !== null) throw new Error('Local Next server did not start');
            await new Promise(resolveWait => setTimeout(resolveWait, 500));
        }
    }
    const result = await request(pdfPath);
    assert.equal(result.status, 200, await result.clone().text());
    for (const [name, expected] of Object.entries({ 'content-type': 'application/pdf',
        'cache-control': 'private, no-store, max-age=0', 'x-frame-options': 'SAMEORIGIN',
        'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })) assert.equal(result.headers.get(name), expected, name);
    assert(result.headers.get('content-security-policy').includes("frame-ancestors 'self'"));
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), readFileSync(fixture));
    console.log('PASS: real built PDF route returned exact fixture bytes and private response headers');
    assert.equal((await request(pdfPath, false)).status, 403);
    assert.equal((await request(pdfPath.replace(encodeURIComponent('가짜학생'), encodeURIComponent('다른가짜학생')))).status, 403);
    assert.equal((await request('/api/proxy-pdf?url=https://example.invalid/test.pdf')).status, 410);
    console.log('PASS: no session, wrong child, and retired proxy rejected by built routes');
    await publication(false);
    const revoked = await request(pdfPath); assert.equal(revoked.status, 404);
    assert(!(await revoked.text()).includes('%PDF-'));
    await publication(true);
    const lookup = await request('/api/parent/lookup?name=' + encodeURIComponent('가짜학생'));
    const lookupText = await lookup.text(); assert.equal(lookup.status, 200, lookupText);
    assert(lookupText.includes('/api/parent/feedback-pdf?')); assert(!lookupText.includes('s3.us-west-2'));
    assert.equal((await request('/api/parent/session?name=' + encodeURIComponent('가짜학생'))).status, 200);
    console.log('PASS: publication revocation, protected list link, and parent session route');
    server = createServer(async (req, res) => {
        try {
            if (req.headers.host !== '127.0.0.1:3038') { res.writeHead(403).end(); return; }
            const url = new URL(req.url, origin);
            if (req.method !== 'GET') { res.writeHead(405).end(); return; }
            if (url.pathname === '/_lab/start') {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
                    'Set-Cookie': `${cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600`,
                    'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; frame-ancestors 'self'" });
                res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><title>가짜 PDF 시험 준비</title><p>실제 자료 없는 로컬 시험</p><script>localStorage.setItem("codingssok_parent_student","가짜학생");localStorage.setItem("codingssok_parent_verified_v2","true");localStorage.setItem("codingssok_parent_allowed_students_v2",JSON.stringify(["가짜학생"]));location.replace("/parent/feedback");</script></html>');
                return;
            }
            if (url.pathname === '/_lab') {
                const narrow = url.searchParams.get('width') === '390';
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
                    'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; frame-ancestors 'self'" });
                res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>로컬 PDF 표시 시험 - 실제 자료 없음</title><style>body{font:16px sans-serif;background:#e2e8f0;margin:0;padding:16px}nav{margin:0 0 12px}a{margin-right:16px}iframe{display:block;background:white;border:1px solid #94a3b8;margin:auto;max-width:100%;height:850px;width:${narrow ? '390px' : '1100px'}}</style><nav>가짜 자료 / 로컬 시험만 · <a href="/_lab">컴퓨터 폭</a><a href="/_lab?width=390">휴대폰 폭 390px</a><a href="/_lab/start" target="_blank">페이지 직접 열기</a></nav><iframe title="실제 학부모 페이지 로컬 시험" src="/_lab/start"></iframe></html>`);
                return;
            }
            if (!(url.pathname.startsWith('/parent/') || url.pathname.startsWith('/api/parent/')
                || url.pathname.startsWith('/_next/') || url.pathname.startsWith('/images/')
                || ['/parent-manifest.json', '/manifest-parent.json', '/icon.png', '/api/proxy-pdf'].includes(url.pathname))) {
                res.writeHead(404).end(); return;
            }
            const upstream = await fetch(base + url.pathname + url.search, { redirect: 'manual',
                headers: { cookie: req.headers.cookie || '', 'sec-fetch-site': 'same-origin' } });
            const headers = Object.fromEntries(upstream.headers);
            delete headers['content-encoding']; delete headers['transfer-encoding']; delete headers['content-length'];
            // Keep PDF route headers exact. Restrict HTML's browser traffic to the local fixture.
            if (headers['content-type']?.includes('text/html')) headers['content-security-policy'] = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'";
            res.writeHead(upstream.status, headers); res.end(Buffer.from(await upstream.arrayBuffer()));
        } catch { res.writeHead(502, { 'Cache-Control': 'no-store' }).end('Local fixture request failed'); }
    });
    await new Promise((resolveListen, reject) => { server.once('error', reject); server.listen(3038, '127.0.0.1', resolveListen); });
    console.log('READY: http://127.0.0.1:3038/_lab - FAKE DATA ONLY; no external upstream traffic');
    const lifetime = setTimeout(() => { stop(); process.exit(0); }, 30 * 60_000);
    lifetime.unref();
} catch (error) { console.error(error.message); stop(); process.exitCode = 1; }
