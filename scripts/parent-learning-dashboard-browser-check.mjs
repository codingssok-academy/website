// Local Next UI, fake API responses, and an external-network guard only.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

for (const file of ['.env', '.env.local', '.env.development', '.env.development.local']) {
    assert(!existsSync(file), 'Environment files refused');
}
// Refuse to reuse or stop a server owned by another task.
await new Promise((done, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(3046, '127.0.0.1', () => probe.close(done));
});

const env = { ...process.env };
for (const key of Object.keys(env)) {
    if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|VERCEL|AWS|GOOGLE|NEXT_PUBLIC/i.test(key)) delete env[key];
}
Object.assign(env, {
    NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', NEXT_DIST_DIR: '.next-material-live-test',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-offline-key',
    SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'fake-offline-service-key',
    SUPABASE_ACCESS_CODE_MODE: 'hashed', PARENT_SESSION_SECRET: 'fake-offline-parent-secret-not-for-deployment',
    PARENT_LOGOUT_LAB: 'offline-only', GROWTH_PREVIEW_LOCAL_ONLY: '1',
    NODE_OPTIONS: `--require="${resolve('scripts/fixtures/parent-logout-offline-guard.cjs').replaceAll('\\', '/')}"`,
});
const base = 'http://127.0.0.1:3046';
const child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3046'], {
    env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.resume();
child.stderr.resume();
let browser;
const stopOwnedServer = () => {
    if (child.exitCode !== null) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else child.kill();
};
process.once('exit', stopOwnedServer);

const fixture = {
    found: true,
    student: {
        id: 'fake-student', name: '가짜학생', school: '가짜초등학교', grade: '5학년', currentClass: '가짜 프로젝트반',
        totalXp: 1250, level: 3, tier: 'Iron', streak: 2, bestStreak: 3, accuracy: 80,
        totalCodeRuns: 10, totalProblems: 7, lastActive: '2026-09-09',
    },
    xp: { total: 1250, today: 30, weekly: [] },
    activity: {
        todayMinutes: 25, totalMinutes: 80, scope: 'last_30_days', periodStart: '2026-08-11', periodEnd: '2026-09-09', timeZone: 'Asia/Seoul',
        recent: [{ page_title: '가짜 반복문 학습', created_at: '2026-09-09' }],
    },
    feedbacks: [], codeHistory: [], announcements: [],
    growth: {
        current: { id: 'fake-growth', classProgress: '가짜 반복문 프로젝트', strengths: '끝까지 스스로 해결했어요.', currentGoal: '가짜 다음 목표', parentFeedback: '가짜 선생님 이야기', recordedAt: '2026-09-09' },
        history: [],
    },
    attendance: null, files: [], studyNotes: { count30d: 0, latestAt: null }, learningAccountLinked: true,
    courses: [
        { courseId: '11', progress: 40, completedLessonsCount: 6, isCompleted: false, updatedAt: '2026-09-09' },
        { courseId: '3', progress: 100, completedLessonsCount: 12, isCompleted: true, updatedAt: '2026-09-09' },
    ],
};

try {
    for (let attempt = 0; ; attempt++) {
        try {
            assert.equal((await fetch(base + '/api/parent/session', { signal: AbortSignal.timeout(10000) })).status, 401);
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
            localStorage.setItem('codingssok_parent_student', '가짜학생');
            localStorage.setItem('codingssok_parent_verified_v2', 'true');
        });
        let mode = 'success';
        await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin !== base) return route.abort();
            if (url.pathname === '/api/parent/session') {
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, allowedStudents: ['가짜학생'] }) });
            }
            if (url.pathname === '/api/parent/v2/dashboard') {
                const payload = mode === 'unlinked' ? { ...fixture, learningAccountLinked: false, courses: [] }
                    : mode === 'empty' ? { ...fixture, courses: [] } : fixture;
                return route.fulfill({ status: mode === 'error' ? 503 : 200, contentType: 'application/json', body: JSON.stringify(mode === 'error' ? { error: '가짜 오류' } : payload) });
            }
            if (url.pathname.startsWith('/api/')) return route.abort();
            return route.continue();
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(base + '/parent/dashboard');
        await page.getByRole('heading', { name: '자동 학습 현황', exact: true }).waitFor({ timeout: 60000 });
        await page.getByRole('progressbar', { name: '디지털 창작자 학습 진도' }).waitFor();
        assert.equal(await page.getByText('완료 단원 6개', { exact: true }).count(), 1);
        assert.equal(await page.getByRole('heading', { name: 'Growth 2.0', exact: true }).count(), 1);
        const screenshotPath = resolve(`.next-material-live-test/parent-learning-${viewport.width}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: true });
        const overflow = await page.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
        assert(overflow.document <= viewport.width && overflow.body <= viewport.width, `Horizontal overflow: ${JSON.stringify(overflow)}`);
        const region = await page.getByRole('region', { name: '자동 학습 현황' }).boundingBox();
        assert(region && region.x >= 0 && region.x + region.width <= viewport.width, 'Learning card clipped');

        mode = 'error';
        await page.getByRole('button', { name: '통합 현황 새로고침' }).click();
        await page.getByRole('alert').filter({ hasText: '이전에 확인한 기록' }).waitFor();
        assert.equal(await page.getByText('완료 단원 6개', { exact: true }).count(), 1);
        mode = 'unlinked';
        await page.getByRole('button', { name: '통합 현황 새로고침' }).click();
        await page.getByText(/학원에 계정 연결을 요청/).waitFor();
        assert.equal(await page.getByRole('progressbar').count(), 0);
        mode = 'empty';
        await page.getByRole('button', { name: '통합 현황 새로고침' }).click();
        await page.getByText(/아직 저장된 학습 진도가 없습니다/).waitFor();
        assert.deepEqual(errors, [], 'Unexpected browser exceptions');
        console.log(`PASS ${viewport.width}x${viewport.height}: progress, teacher separation, no horizontal overflow, cached error, unlinked, empty; screenshot=${screenshotPath}`);
        await context.close();
    }
} finally {
    await browser?.close();
    stopOwnedServer();
    process.removeListener('exit', stopOwnedServer);
}
