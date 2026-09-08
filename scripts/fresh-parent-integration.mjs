import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, cpSync, symlinkSync, unlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runParentIntegration, TEST_ORIGIN } from './lib/fresh-parent-integration.mjs';
import { waitForFakeVisibility } from './lib/fresh-notion-visibility-wait.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
export async function startServer(keys, offline = false) {
    for (const file of ['.env', '.env.local', '.env.development', '.env.development.local']) {
        if (existsSync(resolve(root, file))) throw new Error('Environment file present');
    }
    const env = { ...process.env };
    if (offline && (keys.databaseKey !== 'offline-only-database' || keys.notionKey !== 'offline-only-notion')) throw new Error('Fake keys required');
    const counterDir = mkdtempSync(resolve(tmpdir(), 'codingssok-parent-lab-'));
    const counter = resolve(counterDir, 'count.txt');
    const nonce = randomUUID();
    // Isolate generated Next/TypeScript files from the user's checkout.
    for (const file of ['src', 'package.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs']) {
        if (existsSync(resolve(root, file))) cpSync(resolve(root, file), resolve(counterDir, file), { recursive: true });
    }
    symlinkSync(resolve(root, 'node_modules'), resolve(counterDir, 'node_modules'), 'junction');
    for (const name of Object.keys(env)) {
        if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|UPSTASH|SENTRY|KAKAO|VAPID|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|GITHUB|^GH_|VERCEL|NETLIFY|^AWS_|SMTP|MAIL|AZURE|GOOGLE|^GCP_|^NEXT_PUBLIC|NODE_OPTIONS/i.test(name)) delete env[name];
    }
    Object.assign(env, { NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1',
        NEXT_DIST_DIR: '.next', FRESH_PARENT_INTEGRATION: 'private-only',
        FRESH_NOTION_COUNTER: counter, FRESH_LAB_RUN: nonce,
        FRESH_PARENT_OFFLINE: offline ? '1' : '0',
        FRESH_OFFLINE_VISIBILITY_FILE: offline ? resolve(counterDir, 'visibility.txt') : '',
        NEXT_PUBLIC_SUPABASE_URL: TEST_ORIGIN,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'unused-local-parent-integration-placeholder',
        SUPABASE_SERVICE_ROLE_KEY: keys.databaseKey, SUPABASE_ACCESS_CODE_MODE: 'hashed',
        PARENT_SESSION_SECRET: randomUUID() + randomUUID(),
        GROWTH_NOTION_API_KEY: keys.notionKey, GROWTH_NOTION_FEEDBACK_DB_ID: '34d4099d-c729-484f-b3dd-3fd8a345d811',
        NODE_OPTIONS: `--require="${resolve(root, 'scripts/fixtures/fresh-parent-live-guard.cjs').replaceAll('\\', '/')}"`,
    });
    // A private server: no browser navigation, no deployment, no public port binding.
    const child = spawn(process.execPath, [resolve(root, 'node_modules/next/dist/bin/next'), 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', '3042'],
        { cwd: counterDir, env, windowsHide: true, stdio: ['ignore', offline ? 'inherit' : 'ignore', offline ? 'inherit' : 'ignore', 'ipc'] });
    let spawnError = false;
    child.on('error', () => { spawnError = true; });
    const stop = async () => {
        // next dev may own a worker; taskkill is scoped to this exact child PID.
        if (child.pid && process.platform === 'win32') {
            await new Promise(resolveDone => {
                const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
                killer.on('error', resolveDone); killer.on('exit', resolveDone);
            });
        } else if (child.pid) child.kill();
        // Exact mkdtemp directory only; remove junction before recursive cleanup.
        if (dirname(counterDir) !== resolve(tmpdir()) || !basename(counterDir).startsWith('codingssok-parent-lab-')) throw new Error('Unsafe cleanup path');
        unlinkSync(resolve(counterDir, 'node_modules'));
        rmSync(counterDir, { recursive: true });
    };
    const request = async (path, options = {}) => {
        if (!path.startsWith('/api/parent/')) throw new Error('Unexpected local path');
        const response = await fetch('http://127.0.0.1:3042' + path, { ...options, redirect: 'manual', signal: AbortSignal.timeout(60000) });
        if (response.headers.get('x-fresh-lab-run') !== nonce) throw new Error('Unrelated server');
        return response;
    };
    try {
        // Confirm our child started, not an unrelated pre-existing listener.
        const deadline = Date.now() + 120000;
        while (Date.now() < deadline) {
            if (spawnError || child.exitCode !== null) throw new Error('Server failed');
            try {
                const response = await request('/api/parent/lookup?name=' + encodeURIComponent('가짜통합학생'));
                if (response.status === 403) return { request, stop,
                    ...(offline ? { setOfflineVisibility: visible => writeFileSync(resolve(counterDir, 'visibility.txt'), visible ? 'public' : 'private') } : {}),
                    notionCalls: () => existsSync(counter) ? readFileSync(counter, 'utf8').trim().split('\n').length : 0 };
            } catch { /* Wait for compilation, never retry a database mutation. */ }
            await new Promise(done => setTimeout(done, 500));
        }
        throw new Error('Server unavailable');
    } catch { await stop(); throw new Error('Server unavailable'); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
let input = '';
let keys;
try {
    if (process.argv.length !== 3 || !['--fake-private-integration', '--fake-public-integration'].includes(process.argv[2])) throw new Error();
    for await (const chunk of process.stdin) { input += chunk; if (input.length > 2048) throw new Error(); }
    keys = JSON.parse(input);
    const result = await runParentIntegration(keys, { startServer,
        ...(process.argv[2] === '--fake-public-integration' ? { setVisibility: visible => waitForFakeVisibility(keys.notionKey, visible) } : {}) });
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
} catch {
    console.log(JSON.stringify({ ok: false, stage: 'input-or-launch', publicFeedbackVerified: false }));
    process.exitCode = 1;
} finally {
    input = '';
    if (keys) { keys.databaseKey = ''; keys.notionKey = ''; }
}
}
