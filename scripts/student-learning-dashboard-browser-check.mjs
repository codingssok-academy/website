// Actual local Next layout with a fake preview user and intercepted XP only.
// This verifies UI request wiring, not production authentication or database writes.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

for (const file of ['.env', '.env.local', '.env.development', '.env.development.local']) assert(!existsSync(file), 'Environment files refused');
await new Promise((done, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(3047, '127.0.0.1', () => probe.close(done));
});
const env = { ...process.env };
for (const key of Object.keys(env)) {
    if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|VERCEL|AWS|GOOGLE|NEXT_PUBLIC/i.test(key)) delete env[key];
}
Object.assign(env, {
    NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', NEXT_DIST_DIR: '.next-material-live-test',
    NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
    PARENT_LOGOUT_LAB: 'offline-only', GROWTH_PREVIEW_LOCAL_ONLY: '1',
    NODE_OPTIONS: `--require="${resolve('scripts/fixtures/parent-logout-offline-guard.cjs').replaceAll('\\', '/')}"`,
});
const base = 'http://127.0.0.1:3047';
const child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3047'], {
    env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.resume(); child.stderr.resume();
let browser;
const stopOwnedServer = () => {
    if (child.exitCode !== null) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else child.kill();
};
process.once('exit', stopOwnedServer);

try {
    for (let attempt = 0; ; attempt++) {
        try {
            assert.equal((await fetch(base + '/dashboard/learning', { signal: AbortSignal.timeout(10000) })).status, 200);
            break;
        } catch {
            assert(attempt < 30 && child.exitCode === null, 'Startup failed');
            await new Promise(done => setTimeout(done, 500));
        }
    }
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
        const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
        await context.addInitScript(() => {
            localStorage.setItem('codingssok_user', JSON.stringify({
                id: 'fake-layout-browser-user', name: '가짜화면학생', email: 'fake@example.invalid', role: 'student',
                xp: 120, level: 2, streak: 0, joinedAt: '2026-09-09',
            }));
            localStorage.setItem('codingssok_progress:guest', JSON.stringify({ xp: 120, level: 2 }));
        });
        const requests = [];
        await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin !== base) return route.abort();
            if (url.pathname === '/api/xp') {
                requests.push(route.request().postDataJSON());
                return route.fulfill({ status: requests.length === 1 ? 503 : 200, contentType: 'application/json', body: JSON.stringify(
                    requests.length === 1 ? { error: '가짜 오류' } : { xp: 135, level: 2, delta: 15, duplicate: false, levelUp: false },
                ) });
            }
            if (url.pathname.startsWith('/api/')) return route.abort();
            return route.continue();
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(base + '/dashboard/learning');
        const retry = page.getByRole('button', { name: '로그인 학습 포인트 다시 시도', exact: true });
        await retry.waitFor({ timeout: 60000 });
        assert.equal(requests.length, 1, 'Provider failed to start one login-points request');
        const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
        assert.deepEqual(requests[0], { action: 'award', type: 'attendance', item_id: `attendance:${today}` });
        assert.equal(await page.evaluate(() => localStorage.getItem('codingssok_login_learning_points:fake-layout-browser-user')), null);
        await retry.click();
        await page.getByText(/로그인 학습 포인트: 오늘 기록 확인 완료/).waitFor();
        assert.equal(requests.length, 2, 'Retry must make exactly one new request');
        assert.equal(await page.evaluate(() => localStorage.getItem('codingssok_login_learning_points:fake-layout-browser-user')), today);
        await page.screenshot({ path: resolve(`.next-material-live-test/student-learning-${viewport.width}.png`), fullPage: true });
        await page.reload();
        await page.getByText(/로그인 학습 포인트: 오늘 기록 확인 완료/).waitFor();
        assert.equal(requests.length, 2, 'Confirmed daily request repeated after reload');
        // Existing preview-only limitation: LearningResumeCard calls .not(),
        // which the unchanged no-config Supabase stub does not implement.
        const knownPreviewError = 'supabase.from(...).select(...).eq(...).not is not a function';
        assert.deepEqual(errors.filter(error => error !== knownPreviewError), [], 'New browser exceptions');
        if (errors.length) console.log(`KNOWN ${viewport.width}px: ${errors.length} existing offline LearningResumeCard .not() exceptions; not modified`);
        console.log(`PASS ${viewport.width}x${viewport.height}: actual AuthProvider -> fake preview student -> POST /api/xp; KST key, 503 notice, retry 200, confirmed cache, reload dedup, no new runtime exception`);
        await context.close();
    }
} finally {
    await browser?.close();
    stopOwnedServer();
    process.removeListener('exit', stopOwnedServer);
}
