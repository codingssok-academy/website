import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitForFakeVisibility } from './lib/fresh-notion-visibility-wait.mjs';
import { TEST_DATABASE, TEST_PAGE } from './check-fresh-notion-live.mjs';
const key = 'ntn_' + 'x'.repeat(30);
const page = visible => ({ id: TEST_PAGE, archived: false, in_trash: false,
    parent: { type: 'database_id', database_id: TEST_DATABASE }, properties: {
        '학생 ID': { type: 'rich_text', rich_text: [{ plain_text: '11111111-1111-4111-8111-111111111111' }] },
        '피드백 상태': { status: { name: '완료' } }, '학부모 공개': { type: 'checkbox', checkbox: visible },
    } });
test('requests only GET on exact fake page and verifies state after external toggle', async () => {
    let calls = 0; let notice;
    await waitForFakeVisibility(key, true, { notify: value => { notice = value; }, pause: async () => {},
        fetcher: async (url, options) => {
            assert.equal(url, `https://api.notion.com/v1/pages/${TEST_PAGE}`);
            assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error');
            return Response.json(page(++calls > 1));
        } });
    assert.equal(calls, 2); assert(!notice.includes(key)); assert.equal(JSON.parse(notice).visible, true);
});
test('wrong student refuses publication confirmation', async () => {
    const wrong = page(true); wrong.properties['학생 ID'].rich_text[0].plain_text = 'wrong-student';
    await assert.rejects(waitForFakeVisibility(key, true, { notify: () => {}, fetcher: async () => Response.json(wrong) }));
});
test('timeout is an error, not confirmation', async () => {
    await assert.rejects(waitForFakeVisibility(key, false, { timeoutMs: 0, notify: () => {}, fetcher: () => assert.fail('network') }));
});
