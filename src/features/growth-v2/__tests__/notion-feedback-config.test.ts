import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveNotionFeedbackConnection } from "../parent/notion-feedback-config";
import {
    getNotionFeedbackHeaders,
    isNotionFeedbackConfigured,
    queryNotionFeedbackPagesByStudent,
} from "@/lib/notion-feedback";

const fakeDatabaseId = "11111111-1111-4111-8111-111111111111";
const fakeLegacyDatabaseId = "22222222-2222-4222-8222-222222222222";
const fetchMock = vi.fn();

describe("fresh Notion feedback connection isolation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal("fetch", fetchMock);
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        vi.stubEnv("NOTION_API_KEY", "fake-legacy-key");
        vi.stubEnv("NOTION_FEEDBACK_DB_ID", fakeLegacyDatabaseId);
        vi.stubEnv("GROWTH_NOTION_API_KEY", "");
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", "");
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it.each([
        ["", ""],
        ["fake-fresh-key", ""],
        ["", fakeDatabaseId],
        ["  ", fakeDatabaseId],
        ["fake-fresh-key", "not-a-database-id"],
        ["fake-fresh-key", `https://notion.invalid/${fakeDatabaseId}`],
        ["fake-fresh-key", `${fakeDatabaseId}/query?other=1`],
        ["fake-fresh-key", "-".repeat(32)],
    ])("does not fall back or send a request for incomplete/invalid settings (%s, %s)", async (key, id) => {
        vi.stubEnv("GROWTH_NOTION_API_KEY", key);
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", id);
        expect(resolveNotionFeedbackConnection()).toBeNull();
        expect(isNotionFeedbackConfigured()).toBe(false);
        expect(getNotionFeedbackHeaders).toThrow("수업 피드백 연결이 설정되지 않았습니다.");
        expect(await queryNotionFeedbackPagesByStudent("가짜학생")).toEqual([]);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([fakeDatabaseId, fakeDatabaseId.replaceAll("-", ""), "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"])(
        "accepts an explicit Notion database ID without a URL (%s)", (id) => {
            vi.stubEnv("GROWTH_NOTION_API_KEY", " fake-fresh-key ");
            vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", ` ${id} `);
            expect(resolveNotionFeedbackConnection()).toEqual({ apiKey: "fake-fresh-key", databaseId: id });
            expect(isNotionFeedbackConfigured()).toBe(true);
            expect(getNotionFeedbackHeaders().Authorization).toBe("Bearer fake-fresh-key");
        },
    );

    it("keeps every page on the explicit fresh connection", async () => {
        vi.stubEnv("GROWTH_NOTION_API_KEY", "fake-fresh-key");
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", fakeDatabaseId);
        fetchMock
            .mockResolvedValueOnce(Response.json({ results: [{ id: "fake-page-1" }], has_more: true, next_cursor: "fake-cursor" }))
            .mockResolvedValueOnce(Response.json({ results: [{ id: "fake-page-2" }], has_more: false, next_cursor: null }));
        expect(await queryNotionFeedbackPagesByStudent("가짜학생")).toEqual([{ id: "fake-page-1" }, { id: "fake-page-2" }]);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        for (const [url, options] of fetchMock.mock.calls) {
            expect(url).toBe(`https://api.notion.com/v1/databases/${fakeDatabaseId}/query`);
            expect(options.headers.Authorization).toBe("Bearer fake-fresh-key");
            expect(options.cache).toBe("no-store");
            expect(JSON.parse(options.body).filter).toEqual({ property: "학생 이름", rich_text: { equals: "가짜학생" } });
        }
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).start_cursor).toBe("fake-cursor");
    });

    it("does not retry with legacy access after a fresh Notion error", async () => {
        vi.stubEnv("GROWTH_NOTION_API_KEY", "fake-fresh-key");
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", fakeDatabaseId);
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
        await expect(queryNotionFeedbackPagesByStudent("가짜학생")).rejects.toThrow("노션 조회 실패");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("preserves the explicit legacy connection outside hashed mode", () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy");
        vi.stubEnv("GROWTH_NOTION_API_KEY", "fake-fresh-key");
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", fakeDatabaseId);
        expect(resolveNotionFeedbackConnection()).toEqual({ apiKey: "fake-legacy-key", databaseId: fakeLegacyDatabaseId });
    });

    it("preserves the legacy default only in legacy mode", () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy");
        vi.stubEnv("NOTION_FEEDBACK_DB_ID", "");
        expect(resolveNotionFeedbackConnection()?.databaseId).toBe("3279bd0e-91c9-802f-b0bf-e8336861f74c");
        expect(fetchMock).not.toHaveBeenCalled();
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", " HASHED ");
        expect(resolveNotionFeedbackConnection()).toBeNull();
    });

    it("does not borrow a fresh key for an unconfigured legacy connection", () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy");
        vi.stubEnv("NOTION_API_KEY", "");
        vi.stubEnv("GROWTH_NOTION_API_KEY", "fake-fresh-key");
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", fakeDatabaseId);
        expect(resolveNotionFeedbackConnection()).toBeNull();
    });
});
