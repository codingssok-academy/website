// Actual built HTTP auth -> server-issued cookie -> feedback. Fake upstreams only.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    assert(!existsSync(resolve(root, name)), 'Environment files must be absent');
}
const env = { ...process.env };
for (const name of Object.keys(env)) {
    if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|UPSTASH|SENTRY|KAKAO|VAPID|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|GITHUB|^GH_|VERCEL|NETLIFY|^AWS_|SMTP|MAIL|AZURE|GOOGLE|^GCP_|^NEXT_PUBLIC/i.test(name)) delete env[name];
}
Object.assign(env, { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', FRESH_LOGIN_LAB: 'offline-only',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-publishable-key-for-offline-responsive-build-only',
    SUPABASE_SERVICE_ROLE_KEY: 'fake-local-service-key', SUPABASE_ACCESS_CODE_MODE: 'hashed',
    PARENT_SESSION_SECRET: 'fake-login-lab-secret-never-deploy', GROWTH_NOTION_API_KEY: 'fake-local-notion-key',
    GROWTH_NOTION_FEEDBACK_DB_ID: '11111111-1111-4111-8111-111111111111',
    NODE_OPTIONS: `--require="${resolve(root, 'scripts/fixtures/parent-login-offline-preload.cjs').replaceAll('\\', '/')}"`,
});
const next = resolve(root, 'node_modules/next/dist/bin/next');
function launch(args, ipc = false) {
    const child = spawn(process.execPath, [next, ...args], { cwd: root, env, windowsHide: true,
        stdio: ipc ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', data => process.stdout.write(data));
    child.stderr.on('data', data => process.stderr.write(data));
    return child;
}
const build = launch(['build']);
assert.equal(await new Promise((ok, fail) => { build.once('error', fail); build.once('exit', ok); }), 0, 'Offline build failed');
const child = launch(['start', '--hostname', '127.0.0.1', '--port', '3041'], true);
process.on('exit', () => child.kill());
const base = 'http://127.0.0.1:3041';
const lookup = '/api/parent/lookup?name=' + encodeURIComponent('가짜학생');
let checks = 0;
const pass = label => { checks++; console.log('PASS: ' + label); };
async function state(change = {}) {
    return new Promise((ok, fail) => {
        const timer = setTimeout(() => { child.off('message', onMessage); fail(new Error('Fixture IPC timeout')); }, 3000);
        function onMessage(message) {
            if (message?.type !== 'login-fixture-state') return;
            clearTimeout(timer); child.off('message', onMessage); ok(message);
        }
        child.on('message', onMessage); child.send({ type: 'login-fixture', ...change });
    });
}
const request = (path, cookie = '') => fetch(base + path, { headers: { cookie }, redirect: 'manual' });
const auth = pin => fetch(base + '/api/parent/auth', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '가짜학생', pin }) });
try {
    for (let i = 0; ; i++) {
        try { await request('/api/proxy-pdf'); break; } catch {
            if (i > 30 || child.exitCode !== null) throw new Error('Local server unavailable');
            await new Promise(ok => setTimeout(ok, 500));
        }
    }
    assert.equal((await request(lookup)).status, 403); pass('no session rejected');
    const wrong = await auth('00000'); assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get('set-cookie'), null); pass('wrong PIN rejected without cookie');
    const login = await auth('12345'); assert.equal(login.status, 200);
    const loginData = await login.json(); assert.equal(loginData.mode, 'hashed');
    const setCookie = login.headers.get('set-cookie');
    assert(setCookie && /HttpOnly/i.test(setCookie) && /SameSite=lax/i.test(setCookie) && /Secure/i.test(setCookie));
    const cookie = setCookie.split(';')[0]; pass('real auth route issued protected cookie');
    const response = await request(lookup, cookie); assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json(); assert.equal(body.totalFeedbacks, 1);
    assert.equal(body.feedbacks[0].contentLearned, '가짜 로그인 연계 수업');
    assert(!JSON.stringify(body).includes('INTERNAL_NEVER_RETURN')); pass('issued cookie loads public feedback only');
    const before = (await state()).notionCalls;
    assert.equal((await request('/api/parent/lookup?name=' + encodeURIComponent('다른가짜학생'), cookie)).status, 403);
    assert.equal((await state()).notionCalls, before); pass('other child blocked before Notion');
    assert.equal((await request(lookup, cookie + 'tampered')).status, 403); pass('tampered cookie rejected');
    await state({ published: false });
    const hidden = await request(lookup, cookie); assert.equal(hidden.status, 200);
    assert.equal((await hidden.json()).totalFeedbacks, 0); pass('withdrawn feedback hidden');
    await state({ active: false });
    assert.equal((await request(lookup, cookie)).status, 403); pass('deactivated student cookie denied');
    assert.equal((await auth('12345')).status, 401); pass('deactivated student cannot login');
    console.log(JSON.stringify({ ok: true, checks, realHttpAuth: true, upstreams: 'all-fake', onlineDatabaseVerified: false, browserVerified: false }));
} finally { child.kill(); }
