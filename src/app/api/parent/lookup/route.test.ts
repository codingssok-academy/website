import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createAdminClient: vi.fn(), createServerClient: vi.fn(),
    verifyParentSessionToken: vi.fn(), canParentSessionReadStudent: vi.fn(),
    rateLimit: vi.fn(), fetch: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createServerClient }));
vi.mock("@/lib/parent-session", () => ({
    PARENT_SESSION_COOKIE: "fake_parent_session", verifyParentSessionToken: mocks.verifyParentSessionToken,
}));
vi.mock("@/lib/parent-session-access", () => ({ canParentSessionReadStudent: mocks.canParentSessionReadStudent }));
vi.mock("@/lib/parent-code-reference", () => ({ findReferenceParentCode: vi.fn(() => null) }));
vi.mock("@/lib/postgres-admin", () => ({
    hasDatabaseAdmin: vi.fn(() => false), canParentSessionReadStudentFromDatabase: vi.fn(() => false),
}));
vi.mock("@/lib/parent-edge", () => ({ callParentPortalEdge: vi.fn(() => ({ ok: false })) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.rateLimit }));

import { GET } from "./route";

const fakeDatabaseId = "11111111-1111-4111-8111-111111111111";
const fakePageId = "33333333-3333-4333-8333-333333333333";
function request() {
    return GET(new NextRequest(`https://preview.invalid/api/parent/lookup?name=${encodeURIComponent("가짜학생")}`, {
        headers: { cookie: "fake_parent_session=fake-signed-session" },
    }));
}
function configureFresh() {
    vi.stubEnv("GROWTH_NOTION_API_KEY", "fake-fresh-key");
    vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", fakeDatabaseId);
}

describe("parent feedback lookup connection handling", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubGlobal("fetch", mocks.fetch);
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        vi.stubEnv("NOTION_API_KEY", "fake-legacy-key");
        vi.stubEnv("NOTION_FEEDBACK_DB_ID", "22222222-2222-4222-8222-222222222222");
        vi.stubEnv("GROWTH_NOTION_API_KEY", "");
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", "");
        mocks.createAdminClient.mockReturnValue({});
        mocks.createServerClient.mockResolvedValue({ auth: { getUser: vi.fn(async () => ({ data: { user: null } })) } });
        mocks.verifyParentSessionToken.mockReturnValue({ studentId: "fake-student", studentNames: ["가짜학생"] });
        mocks.canParentSessionReadStudent.mockResolvedValue(true);
        mocks.rateLimit.mockResolvedValue({ success: true });
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it("explains missing fresh settings without leaking settings or treating them as empty feedback", async () => {
        const response = await request();
        const body = await response.json();
        expect(response.status).toBe(503);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(body).toEqual({
            code: "FEEDBACK_NOT_CONFIGURED",
            error: "수업 피드백 연결을 준비 중입니다. 성장·출석 현황은 아래 ‘현황’ 메뉴에서 확인해주세요.",
        });
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("checks authorization before revealing connection status", async () => {
        mocks.canParentSessionReadStudent.mockResolvedValue(false);
        const response = await request();
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: "학부모 인증이 필요합니다." });
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("does not query a configured Notion connection when access is denied", async () => {
        configureFresh();
        mocks.canParentSessionReadStudent.mockResolvedValue(false);
        expect((await request()).status).toBe(403);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("retains the rate limit ahead of Notion requests", async () => {
        configureFresh();
        mocks.rateLimit.mockResolvedValue({ success: false });
        expect((await request()).status).toBe(429);
        expect(mocks.canParentSessionReadStudent).not.toHaveBeenCalled();
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("uses the fresh key for both the database query and page details", async () => {
        configureFresh();
        mocks.fetch
            .mockResolvedValueOnce(Response.json({ results: [{
                id: fakePageId,
                properties: {
                    "학생 이름": { rich_text: [{ plain_text: "가짜학생" }] },
                    "피드백 상태": { status: { name: "완료" } },
                    "피드백 날짜": { date: { start: "2026-09-07" } },
                },
            }], has_more: false }))
            .mockResolvedValueOnce(Response.json({ results: [
                { type: "heading_2", heading_2: { rich_text: [{ plain_text: "배운 내용" }] } },
                { type: "paragraph", paragraph: { rich_text: [{ plain_text: "가짜 반복문 수업" }] } },
            ] }));
        const response = await request();
        const body = await response.json();
        expect(response.status).toBe(200);
        expect(body.feedbacks[0].contentLearned).toBe("가짜 반복문 수업");
        expect(mocks.fetch).toHaveBeenCalledTimes(2);
        expect(mocks.fetch.mock.calls[0][0]).toBe(`https://api.notion.com/v1/databases/${fakeDatabaseId}/query`);
        expect(mocks.fetch.mock.calls[1][0]).toBe(`https://api.notion.com/v1/blocks/${fakePageId}/children?page_size=100`);
        for (const [, options] of mocks.fetch.mock.calls) {
            expect(options.headers.Authorization).toBe("Bearer fake-fresh-key");
            expect(options.cache).toBe("no-store");
        }
        expect(JSON.stringify(body)).not.toContain("fake-fresh-key");
        expect(JSON.stringify(body)).not.toContain(fakeDatabaseId);
    });

    it("distinguishes a configured empty database from an unconfigured connection", async () => {
        configureFresh();
        mocks.fetch.mockResolvedValueOnce(Response.json({ results: [], has_more: false }));
        const response = await request();
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ found: false, message: '"가짜학생" 학생의 피드백을 찾을 수 없습니다.' });
        expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });

    it("does not fall back or mislabel a Notion failure as missing configuration", async () => {
        configureFresh();
        mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
        const response = await request();
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: "조회 중 오류" });
        expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });

    it("preserves the legacy unavailable response", async () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy");
        vi.stubEnv("NOTION_API_KEY", "");
        const response = await request();
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "서비스 일시 중단" });
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
});
