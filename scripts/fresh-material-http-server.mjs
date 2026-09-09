import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
export async function startMaterialServer(publishable) {
    for (const file of ['.env', '.env.local', '.env.development', '.env.development.local']) assert(!existsSync(file), 'Environment file refused');
    const env = { ...process.env };
    for (const name of Object.keys(env)) if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|VERCEL|AWS|GOOGLE|NEXT_PUBLIC/i.test(name)) delete env[name];
    Object.assign(env, { NODE_ENV: 'development', NEXT_DIST_DIR: '.next-material-live-test', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://opcdcuedhwyuyhzaubpu.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: publishable, SUPABASE_ACCESS_CODE_MODE: 'hashed', FRESH_MATERIAL_HTTP: 'test-only', NODE_OPTIONS: `--require="${resolve('scripts/fixtures/material-fresh-network-guard.cjs').replaceAll('\\', '/')}"` });
    const child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3045'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    // Do not print compiler diagnostics that could include request data.
    child.stdout.resume(); child.stderr.resume();
    const stop = () => child.kill();
    process.once('exit', stop);
    const base = 'http://127.0.0.1:3045/api/growth-v2/course-materials';
    try {
        for (let n = 0; ; n++) {
            try { const response = await fetch(base, { signal: AbortSignal.timeout(60000) }); assert.equal(response.status, 401); break; }
            catch { if (n >= 20 || child.exitCode !== null) throw new Error('Live local API startup failed'); await new Promise(r => setTimeout(r, 500)); }
        }
    } catch (error) { stop(); throw error; }
    return { stop, base };
}
export async function sessionCookie(db) {
    const { data, error } = await db.auth.getSession();
    assert(!error && data.session, 'Test session required');
    const value = 'base64-' + Buffer.from(JSON.stringify(data.session)).toString('base64url');
    const name = 'sb-opcdcuedhwyuyhzaubpu-auth-token';
    if (value.length <= 3000) return `${name}=${value}`;
    return value.match(/.{1,3000}/g).map((part, index) => `${name}.${index}=${part}`).join('; ');
}
