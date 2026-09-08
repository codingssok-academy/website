import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runConnectionSession } from './fresh-parent-connection-session.mjs';
const keys = { databaseKey: 'sb_secret_' + 'x'.repeat(30), notionKey: 'ntn_' + 'y'.repeat(30) };
test('both keys reach the runner, only exact test DB counts are read', async () => {
    let calls = 0;
    const fetcher = async (url, options) => {
        assert.equal(new URL(url).origin, 'https://opcdcuedhwyuyhzaubpu.supabase.co');
        assert.equal(new URL(url).search, '?select=id&limit=0');
        assert.equal(options.method, 'GET');
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.apikey, keys.databaseKey);
        assert.equal(options.headers['User-Agent'], 'codingssok-server-diagnostic/1.0');
        calls++;
        return new Response('[]', { headers: { 'content-range': '*/0' } });
    };
    const result = await runConnectionSession(keys, fetcher, async (key, passedFetch) => {
        assert.equal(key, keys.notionKey); assert.equal(passedFetch, fetcher); return { ok: true };
    });
    assert.equal(calls, 5); assert.equal(result.ok, true); assert.equal(result.websiteSessionVerified, false);
    assert(!JSON.stringify(result).includes(keys.databaseKey));
});
test('missing key prevents every request', async () => {
    const result = await runConnectionSession({}, () => assert.fail('network'));
    assert.equal(result.stage, 'credentials');
});
test('upstream failure is redacted', async () => {
    const result = await runConnectionSession(keys, () => { throw new Error(keys.databaseKey); });
    assert.equal(result.ok, false); assert(!JSON.stringify(result).includes(keys.databaseKey));
});
test('nonempty DB stops before Notion', async () => {
    const result = await runConnectionSession(keys, async () => new Response('[]', { headers: { 'content-range': '*/1' } }), () => assert.fail('Notion'));
    assert.equal(result.stage, 'test-data-not-empty');
});
test('missing count fails closed', async () => {
    assert.equal((await runConnectionSession(keys, async () => new Response('[]'))).ok, false);
});
test('Notion rejection cannot be reported as success', async () => {
    const result = await runConnectionSession(keys, async () => new Response('[]', { headers: { 'content-range': '*/0' } }), async () => ({ ok: false }));
    assert.equal(result.stage, 'notion'); assert.equal(result.ok, false);
});
