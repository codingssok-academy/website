// Aggregate-only readiness audit. Never reads names, PINs, tokens, or row contents.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const origin = 'https://opcdcuedhwyuyhzaubpu.supabase.co';
let key = '';
for await (const chunk of process.stdin) key += chunk;
key = key.trim();
assert(/^sb_secret_[A-Za-z0-9_-]{20,500}$/.test(key), 'New test DB secret required on stdin');
let calls = 0;
const db = createClient(origin, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, options = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? input);
        assert.equal(url.origin, origin);
        assert(['/rest/v1/students', '/rest/v1/profiles'].includes(url.pathname));
        assert.equal(options.method, 'HEAD');
        assert(++calls <= 5, 'Read-only request cap');
        const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
        console.log(`READ-ONLY HEAD: ${url.pathname.split('/').pop()} status=${response.status}`);
        return response;
    } },
});
try {
    const checks = [
        ['studentRecords', db.from('students').select('id', { head: true, count: 'exact' })],
        ['activeRecords', db.from('students').select('id', { head: true, count: 'exact' }).eq('status', 'active')],
        ['activeAuthLinkedRecords', db.from('students').select('id', { head: true, count: 'exact' }).eq('status', 'active').not('auth_user_id', 'is', null)],
        ['activeAuthUnlinkedRecords', db.from('students').select('id', { head: true, count: 'exact' }).eq('status', 'active').is('auth_user_id', null)],
        ['studentRoleProfiles', db.from('profiles').select('id', { head: true, count: 'exact' }).eq('role', 'student')],
    ];
    const summary = { newDatabaseOnly: true };
    for (const [label, query] of checks) {
        const result = await query;
        if (result.error) {
            console.log(`COUNT UNAVAILABLE: ${label} status=${result.status} code=${result.error.code || 'none'}`);
            process.exitCode = 1;
        } else summary[label] = result.count;
    }
    console.log(JSON.stringify(summary));
} finally { key = ''; }
