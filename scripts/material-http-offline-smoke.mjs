// Built Next route test; no real credentials, database or outbound traffic.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = process.cwd();
const fixture = resolve(process.argv[2] || 'missing');
assert(fixture.endsWith('fake-parent-feedback.pdf') && existsSync(fixture));
assert(existsSync(resolve('.next/BUILD_ID')));
for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) assert(!existsSync(name), 'Environment files not allowed');
const env = { ...process.env };
for (const name of Object.keys(env)) if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|VERCEL|AWS|GOOGLE|NEXT_PUBLIC/i.test(name)) delete env[name];
Object.assign(env, { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-publishable-key-for-offline-responsive-build-only', SUPABASE_ACCESS_CODE_MODE: 'hashed', FRESH_PDF_LAB: 'offline-only', FRESH_PDF_FIXTURE: fixture, NODE_OPTIONS: `--require="${resolve('scripts/fixtures/material-http-offline-preload.cjs').replaceAll('\\', '/')}"` });
const child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', '3041'], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
child.stderr.on('data', chunk => process.stderr.write(chunk));
const base = 'http://127.0.0.1:3041/api/growth-v2/course-materials?course=fake&unit=one';
const session = { access_token: 'fake-offline-token', refresh_token: 'fake-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } };
const cookie = 'sb-127-auth-token=base64-' + Buffer.from(JSON.stringify(session)).toString('base64url');
try {
    for (let n = 0; ; n++) {
        try { await fetch(base); break; } catch { assert(n < 30 && child.exitCode === null, 'Server startup failed'); await new Promise(r => setTimeout(r, 500)); }
    }
    const noSession = await fetch(base + '&file=1');
    assert.equal(noSession.status, 401);
    console.log('PASS: no browser session receives HTTP 401');
    const metadata = await fetch(base, { headers: { cookie } });
    assert.equal(metadata.status, 200, await metadata.clone().text());
    assert.equal((await metadata.json()).material.hasFile, true);
    const pdf = await fetch(base + '&file=1', { headers: { cookie } });
    assert.equal(pdf.status, 200, await pdf.clone().text());
    assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), readFileSync(fixture));
    assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    console.log('PASS: built route returns metadata and exact private PDF bytes');
    assert.equal(pdf.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(pdf.headers.get('content-security-policy'), "sandbox; default-src 'none'; base-uri 'none'; frame-ancestors 'self'");
    console.log('PASS: strict material security headers survive Next response handling');
    assert.equal((await fetch(base + '&file=1')).status, 401);
    console.log('PASS: removed session cookie blocks repeat PDF request; not a browser logout UI test');
} finally { child.kill(); }
