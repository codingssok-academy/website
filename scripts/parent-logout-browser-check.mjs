// Real local Next UI + DELETE endpoint; synthetic signed-in GET, no external services.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

for (const f of ['.env', '.env.local', '.env.development', '.env.development.local']) assert(!existsSync(f), 'Environment files refused');
const env = { ...process.env };
for (const k of Object.keys(env)) if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|VERCEL|AWS|GOOGLE|NEXT_PUBLIC/i.test(k)) delete env[k];
Object.assign(env, { NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', NEXT_DIST_DIR: '.next-material-live-test', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-offline-key', SUPABASE_ACCESS_CODE_MODE: 'hashed', PARENT_SESSION_SECRET: 'fake-offline-parent-secret-not-for-deployment', PARENT_LOGOUT_LAB: 'offline-only', NODE_OPTIONS: `--require="${resolve('scripts/fixtures/parent-logout-offline-guard.cjs').replaceAll('\\', '/')}"` });
const base = 'http://127.0.0.1:3046';
env.SUPABASE_URL = 'http://127.0.0.1:9';
env.SUPABASE_SERVICE_ROLE_KEY = 'fake-offline-service-key';
const child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3046'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.resume(); child.stderr.resume();
let browser;
process.once('exit', () => child.kill());
try {
    for (let i = 0; ; i++) {
        try { assert.equal((await fetch(base + '/api/parent/session', { signal: AbortSignal.timeout(10000) })).status, 401); break; }
        catch { assert(i < 30 && child.exitCode === null, 'Startup failed'); await new Promise(r => setTimeout(r, 500)); }
    }
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
        const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
        await context.addCookies([{ name: 'codingssok_parent_session', value: 'fake-cookie', url: base, httpOnly: true, sameSite: 'Lax' }]);
        await context.addInitScript(() => {
            if (!sessionStorage.getItem('lab-seeded')) {
                localStorage.setItem('codingssok_parent_student', '가짜학부모시험');
                localStorage.setItem('codingssok_parent_verified_v2', 'true');
                sessionStorage.setItem('lab-seeded', '1');
            }
        });
        await context.route('**/*', async route => {
            const request = route.request();
            const url = new URL(request.url());
            if (url.origin !== base) return route.abort();
            if (url.pathname === '/api/parent/session' && request.method() === 'GET' && (await context.cookies()).some(c => c.name === 'codingssok_parent_session')) {
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, allowedStudents: ['가짜학부모시험'] }) });
            }
            return route.continue();
        });
        const page = await context.newPage();
        await page.goto(base + '/parent/settings');
        const button = page.getByRole('button', { name: '로그아웃', exact: true });
        await button.waitFor({ timeout: 60000 });
        const box = await button.boundingBox();
        assert(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= viewport.width, 'Button clipped or too small');
        const deleted = page.waitForResponse(r => r.url().endsWith('/api/parent/session') && r.request().method() === 'DELETE');
        await button.click();
        assert.equal((await deleted).status(), 200);
        await button.waitFor({ state: 'detached' });
        assert(!(await context.cookies()).some(c => c.name === 'codingssok_parent_session'));
        assert.equal(await page.evaluate(() => localStorage.getItem('codingssok_parent_verified_v2')), null);
        assert.equal((await context.request.get(base + '/api/parent/session')).status(), 401);
        const pdfQuery = new URLSearchParams({ name: '가짜학부모시험', pageId: '11111111-1111-4111-8111-111111111111', blockId: '22222222-2222-4222-8222-222222222222' });
        assert.equal((await context.request.get(base + '/api/parent/feedback-pdf?' + pdfQuery)).status(), 403);
        await page.reload();
        await page.getByRole('button', { name: '로그아웃', exact: true }).waitFor({ state: 'hidden' });
        console.log(`PASS ${viewport.width}px: visible logout, real cookie deletion, cleared storage, session 401 / PDF 403, reload gated`);
        await context.close();
    }
} finally {
    await browser?.close();
    child.kill();
}
