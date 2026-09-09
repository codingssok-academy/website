// Build with fake configuration only. Never contact a database during release QA.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    assert(!existsSync(resolve(name)), 'Remove private environment files from the test checkout before building');
}
const env = { ...process.env };
for (const name of Object.keys(env)) {
    if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|UPSTASH|SENTRY|KAKAO|VAPID|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|GITHUB|^GH_|VERCEL|NETLIFY|^AWS_|SMTP|MAIL|AZURE|GOOGLE|^GCP_|^NEXT_PUBLIC/i.test(name)) delete env[name];
}
Object.assign(env, {
    NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
    PARENT_LOGOUT_LAB: 'offline-only', SUPABASE_ACCESS_CODE_MODE: 'hashed',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-security-build-public-key',
    SUPABASE_SERVICE_ROLE_KEY: 'fake-security-build-service-key',
    PARENT_SESSION_SECRET: 'fake-security-build-session-secret-never-deploy',
    NODE_OPTIONS: `--require="${resolve('scripts/fixtures/parent-logout-offline-guard.cjs').replaceAll('\\', '/')}"`,
});
const result = spawnSync(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'build'], {
    env, stdio: 'inherit', windowsHide: true,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
