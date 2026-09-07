// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { checkLiveNotion, TEST_DATABASE, TEST_PAGE } from '../../../../scripts/check-fresh-notion-live.mjs';
import schema from '../../../../scripts/fixtures/fresh-notion-schema.json';

const key = 'ntn_' + 'fake'.repeat(10);
const page = () => ({ object: 'page', id: TEST_PAGE, archived: false,
    parent: { type: 'database_id', database_id: TEST_DATABASE }, properties: {
        '학생 ID': { type: 'rich_text', rich_text: [{ plain_text: '11111111-1111-4111-8111-111111111111' }] },
        '피드백 상태': { type: 'status', status: { name: '완료' } },
        '학부모 공개': { type: 'checkbox', checkbox: false },
    } });
function mock(p = page(), list = { object: 'list', results: [], has_more: false }) {
    return vi.fn().mockResolvedValueOnce(Response.json({ ...schema.database, id: TEST_DATABASE }))
        .mockResolvedValueOnce(Response.json(p)).mockResolvedValueOnce(Response.json(list));
}
describe('isolated read-only Notion live probe', () => {
    it('uses only the exact test targets and distinguishes website verification', async () => {
        const fetcher = mock();
        expect(await checkLiveNotion(key, fetcher)).toEqual({ ok: true, schemaCompatible: true,
            fakePageReadable: true, unpublishedQueryEmpty: true, websiteSessionVerified: false, internalMemoFilteringVerified: false });
        expect(fetcher.mock.calls.map(c => c[0])).toEqual([
            `https://api.notion.com/v1/databases/${TEST_DATABASE}`,
            `https://api.notion.com/v1/pages/${TEST_PAGE}`,
            `https://api.notion.com/v1/databases/${TEST_DATABASE}/query`,
        ]);
        for (const [, opts] of fetcher.mock.calls) {
            expect(opts.redirect).toBe('error'); expect(opts.cache).toBe('no-store');
            expect(opts.headers['Notion-Version']).toBe('2022-06-28');
            expect(['GET', 'POST']).toContain(opts.method);
        }
        const filter = JSON.parse(fetcher.mock.calls[2][1].body).filter.and;
        expect(filter).toHaveLength(3);
        expect(filter[2]).toEqual({ property: '학부모 공개', checkbox: { equals: true } });
    });
    it('rejects malformed keys before network access', async () => {
        const f = vi.fn(); expect(await checkLiveNotion('bad', f)).toEqual({ ok: false, stage: 'credential' });
        expect(f).not.toHaveBeenCalled();
    });
    it('stops on incompatible schema', async () => {
        const f = vi.fn().mockResolvedValue(Response.json({}));
        expect(await checkLiveNotion(key, f)).toMatchObject({ ok: false, stage: 'schema' });
        expect(f).toHaveBeenCalledTimes(1);
    });
    it('does not leak authentication error details', async () => {
        const f = vi.fn().mockRejectedValue(new Error(key));
        expect(await checkLiveNotion(key, f)).toEqual({ ok: false, stage: 'schema' });
    });
    it('rejects published records before querying', async () => {
        const p = page(); p.properties['학부모 공개'].checkbox = true;
        const f = mock(p); expect(await checkLiveNotion(key, f)).toEqual({ ok: false, stage: 'fake-page' });
        expect(f).toHaveBeenCalledTimes(2);
    });
    it('rejects another database', async () => {
        const p = page(); p.parent.database_id = TEST_PAGE;
        expect(await checkLiveNotion(key, mock(p))).toEqual({ ok: false, stage: 'fake-page' });
    });
    it('rejects nonempty publication results', async () => {
        const f = mock(); f.mockReset().mockResolvedValueOnce(Response.json({ ...schema.database, id: TEST_DATABASE }))
            .mockResolvedValueOnce(Response.json(page())).mockResolvedValueOnce(Response.json({ object: 'list', results: [{}], has_more: false }));
        expect(await checkLiveNotion(key, f)).toEqual({ ok: false, stage: 'unpublished-filter' });
    });
});
