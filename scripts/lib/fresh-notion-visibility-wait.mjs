import assert from 'node:assert/strict';
import { TEST_DATABASE, TEST_PAGE } from '../check-fresh-notion-live.mjs';

// A read-only key cannot toggle a page. An operator/connected Notion tool must
// perform the requested change on this exact fake page; we verify it via REST.
export async function waitForFakeVisibility(key, visible, { fetcher = fetch, notify = console.log,
    timeoutMs = 120000, pause = ms => new Promise(done => setTimeout(done, ms)) } = {}) {
    assert(typeof visible === 'boolean');
    assert(/^(ntn_|secret_)[A-Za-z0-9_-]{20,500}$/.test(key));
    notify(JSON.stringify({ action: 'SET_FAKE_NOTION_VISIBILITY', pageId: TEST_PAGE, visible }));
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const response = await fetcher(`https://api.notion.com/v1/pages/${TEST_PAGE}`, {
            method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
            headers: { Authorization: `Bearer ${key}`, 'Notion-Version': '2022-06-28' },
        });
        assert(response.ok);
        const page = await response.json();
        const norm = id => (id || '').replaceAll('-', '');
        assert.equal(norm(page.id), norm(TEST_PAGE));
        assert.equal(page.parent?.type, 'database_id');
        assert.equal(norm(page.parent.database_id), norm(TEST_DATABASE));
        assert.equal(page.archived, false); assert(!page.in_trash);
        const props = page.properties;
        assert.equal(props['학생 ID']?.type, 'rich_text');
        assert.equal(props['학생 ID'].rich_text.map(text => text.plain_text).join(''), '11111111-1111-4111-8111-111111111111');
        assert.equal(props['피드백 상태']?.status?.name, '완료');
        assert.equal(props['학부모 공개']?.type, 'checkbox');
        if (props['학부모 공개'].checkbox === visible) return;
        await pause(2000);
    }
    throw new Error('Fake page visibility confirmation timed out');
}
