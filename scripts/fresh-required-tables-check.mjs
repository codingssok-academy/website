// Schema availability only: exact fresh project, no row bodies or writes.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const origin = 'https://opcdcuedhwyuyhzaubpu.supabase.co';
const tables = ['students', 'profiles', 'student_growth_records', 'student_homework', 'homework_completions'];
let key = '';
for await (const chunk of process.stdin) { key += chunk; assert(key.length <= 2048); }
key = key.trim();
assert(/^sb_secret_[A-Za-z0-9_-]{20,500}$/.test(key), 'Fresh DB key required on stdin');
let calls = 0;
const client = createClient(origin, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, options = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input);
        assert.equal(url.origin, origin);
        assert(tables.some(table => url.pathname === `/rest/v1/${table}`));
        assert.equal(options.method || 'GET', 'GET');
        assert.equal(url.searchParams.get('select'), 'id');
        assert.equal(url.searchParams.get('limit'), '0');
        assert(++calls <= tables.length);
        return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
    } },
});
try {
    for (const table of tables) {
        const { error, status, data } = await client.from(table).select('id').limit(0);
        if (!error) assert.deepEqual(data, [], 'Zero-row check required');
        console.log(JSON.stringify({ table, status, available: !error, code: error?.code || null }));
        if (error) process.exitCode = 1;
    }
} finally { key = ''; }
