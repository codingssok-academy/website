import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createAdminClient: vi.fn(), createServerClient: vi.fn(), canParentSessionReadStudent: vi.fn(),
    rateLimit: vi.fn(), fetch: vi.fn(), reference: vi.fn(), database: vi.fn(), edge: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createServerClient }));
vi.mock("@/lib/parent-session-access", () => ({ canParentSessionReadStudent: mocks.canParentSessionReadStudent }));
vi.mock("@/lib/parent-code-reference", () => ({ findReferenceParentCode: mocks.reference }));
vi.mock("@/lib/postgres-admin", () => ({
    hasDatabaseAdmin: mocks.database, canParentSessionReadStudentFromDatabase: vi.fn(),
}));
vi.mock("@/lib/parent-edge", () => ({ callParentPortalEdge: mocks.edge }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.rateLimit }));

import { GET } from "./route";
import { createParentSessionToken, PARENT_SESSION_COOKIE } from "@/lib/parent-session";
import {
    fakeNotionStudent as student, fakeNotionConnection as connection,
    fakeOtherStudentId, fakeNotionPageId, fakeNotionPage,
    fakeNotionList as list, fakeNotionTextBlock as block,
} from "@/features/growth-v2/__tests__/helpers/fresh-notion-fixtures";

const studentRow = { ...student, status: "active", auth_user_id: null, school: null, grade: null, class: null };
type Result = { data: unknown; error: unknown };
function builder(data: unknown, error: unknown = null) {
    const result = { data, error };
    const chain = {
        select: vi.fn(), eq: vi.fn(), in: vi.fn(), limit: vi.fn(), maybeSingle: vi.fn(async () => result),
        then: (resolve: (value: Result) => unknown, reject: (error: unknown) => unknown) => Promise.resolve(result).then(resolve, reject),
    };
    for (const method of [chain.select, chain.eq, chain.in, chain.limit]) method.mockReturnValue(chain);
    return chain;
}
function setStudents(rows: unknown, error: unknown = null) {
    const query = builder(rows, error);
    const from = vi.fn(() => query);
    mocks.createAdminClient.mockReturnValue({ from });
    return { from, query };
}
function token(names = [student.name], ids = [student.id]) {
    return createParentSessionToken({ studentId: ids[0], studentIds: ids, studentNames: names, parentName: student.name });
}
function request(name = student.name, cookie = token(), origin = "https://preview.invalid") {
    return GET(new NextRequest(origin + "/api/parent/lookup?name=" + encodeURIComponent(name), {
        headers: { cookie: PARENT_SESSION_COOKIE + "=" + cookie },
    }));
}
function configureFresh() {
    vi.stubEnv("GROWTH_NOTION_API_KEY", connection.apiKey);
    vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", connection.databaseId);
}
function reply(value: unknown) { mocks.fetch.mockResolvedValueOnce(Response.json(value)); }

describe("parent feedback lookup connection and access handling", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubGlobal("fetch", mocks.fetch);
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        vi.stubEnv("PARENT_SESSION_SECRET", "fake-unit-test-session-secret-only");
        vi.stubEnv("NOTION_API_KEY", "fake-legacy-key");
        vi.stubEnv("NOTION_FEEDBACK_DB_ID", "22222222-2222-4222-8222-222222222222");
        vi.stubEnv("GROWTH_NOTION_API_KEY", "");
        vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", "");
        setStudents([studentRow]);
        mocks.createServerClient.mockResolvedValue({ auth: { getUser: vi.fn(async () => ({ data: { user: null } })) } });
        mocks.canParentSessionReadStudent.mockResolvedValue(true);
        mocks.rateLimit.mockResolvedValue({ success: true });
    });
    afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it("explains missing fresh settings after resolving the signed child's active ID", async () => {
        const { query } = setStudents([studentRow]);
        const response = await request();
        expect(response.status).toBe(503);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(await response.json()).toEqual({
            code: "FEEDBACK_NOT_CONFIGURED",
            error: "수업 피드백 연결을 준비 중입니다. 성장·출석 현황은 아래 ‘현황’ 메뉴에서 확인해주세요.",
        });
        expect(query.in).toHaveBeenCalledWith("id", [student.id]);
        expect(query.eq).toHaveBeenCalledWith("status", "active");
        expect(mocks.canParentSessionReadStudent).not.toHaveBeenCalled();
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it.each(["", "forged.invalid-signature"])("rejects an absent/forged session (%s) before Notion", async cookie => {
        configureFresh();
        const response = await request(student.name, cookie);
        expect(response.status).toBe(403);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("rejects another child's name before reading students or Notion", async () => {
        configureFresh();
        const { from } = setStudents([studentRow]);
        expect((await request("다른가짜학생")).status).toBe(403);
        expect(from).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("rejects an expired signed session before reading Notion", async () => {
        configureFresh(); const cookie = token();
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 13 * 60 * 60 * 1000);
        expect((await request(student.name, cookie)).status).toBe(403);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it.each([
        ["deleted child", []],
        ["inactive child", [{ ...studentRow, status: "deactivated" }]],
        ["unlinked namesake", [{ ...studentRow, id: fakeOtherStudentId }]],
    ])("rejects %s without Notion or legacy fallback", async (_label, rows) => {
        configureFresh(); setStudents(rows);
        expect((await request()).status).toBe(403);
        expect(mocks.fetch).not.toHaveBeenCalled();
        expect(mocks.canParentSessionReadStudent).not.toHaveBeenCalled(); expect(mocks.edge).not.toHaveBeenCalled();
    });

    it("rejects ambiguous linked namesakes instead of selecting the first", async () => {
        configureFresh(); setStudents([studentRow, { ...studentRow, id: fakeOtherStudentId }]);
        expect((await request(student.name, token([student.name], [student.id, fakeOtherStudentId]))).status).toBe(403);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("does not use local reference/old DB/edge access when the fresh client is missing", async () => {
        configureFresh(); mocks.createAdminClient.mockReturnValue(null);
        mocks.reference.mockReturnValue({ name: student.name }); mocks.database.mockReturnValue(true);
        const response = await request(student.name, token(), "http://localhost:3000");
        expect(response.status).toBe(503);
        expect((await response.json()).code).toBe("FEEDBACK_AUTH_UNAVAILABLE");
        expect(mocks.reference).not.toHaveBeenCalled(); expect(mocks.database).not.toHaveBeenCalled();
        expect(mocks.edge).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("reports an authorization DB error without leaking the error or querying Notion", async () => {
        configureFresh(); setStudents(null, { message: "private database diagnostic" });
        const response = await request();
        expect(response.status).toBe(503);
        expect(JSON.stringify(await response.json())).not.toContain("private database diagnostic");
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it.each(["pending", "rejected"])("does not allow a %s staff profile", async approval_status => {
        configureFresh();
        mocks.createServerClient.mockResolvedValue({
            auth: { getUser: vi.fn(async () => ({ data: { user: { id: "fake-staff" } } })) },
            from: vi.fn(() => builder({ role: "admin", approval_status })),
        });
        expect((await request(student.name, "")).status).toBe(403); expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("allows approved staff only through that user's RLS-scoped student query", async () => {
        configureFresh(); reply(list([]));
        const staffStudents = builder([studentRow]);
        const from = vi.fn((table: string) => table === "profiles"
            ? builder({ role: "teacher", approval_status: "approved" }) : staffStudents);
        mocks.createServerClient.mockResolvedValue({
            auth: { getUser: vi.fn(async () => ({ data: { user: { id: "fake-staff" } } })) }, from,
        });
        expect((await request(student.name, "")).status).toBe(200);
        expect(staffStudents.eq).toHaveBeenCalledWith("name", student.name);
        expect(staffStudents.limit).toHaveBeenCalledWith(2);
    });

    it("retains the rate limit ahead of all feedback requests", async () => {
        configureFresh(); mocks.rateLimit.mockResolvedValue({ success: false });
        expect((await request()).status).toBe(429);
        expect(mocks.createAdminClient).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("returns only this child's public record even if Notion supplies mixed records", async () => {
        configureFresh(); const page = fakeNotionPage();
        reply(list([
            fakeNotionPage({ id: fakeOtherStudentId, properties: { ...page.properties,
                "학생 ID": { type: "rich_text", rich_text: [{ plain_text: fakeOtherStudentId }] } } }),
            fakeNotionPage({ properties: { ...page.properties, "학부모 공개": { type: "checkbox", checkbox: false } } }),
            page,
        ]));
        reply(list([block("heading_2", "배운 내용"), block("paragraph", "가짜 반복문 수업")])); reply(page);
        const response = await request(); const body = await response.json();
        expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(body.found).toBe(true); expect(body.totalFeedbacks).toBe(1); expect(body.feedbacks).toHaveLength(1);
        expect(body.feedbacks[0].contentLearned).toBe("가짜 반복문 수업");
        expect(mocks.fetch).toHaveBeenCalledTimes(3);
        expect(mocks.fetch.mock.calls[1][0]).toContain("blocks/" + fakeNotionPageId + "/children");
        for (const [, options] of mocks.fetch.mock.calls) {
            expect(options.headers.Authorization).toBe("Bearer fake-fresh-key"); expect(options.cache).toBe("no-store");
        }
        for (const secret of ["fake-fresh-key", connection.databaseId, "절대공개금지", "notion.invalid/private-page"]) {
            expect(JSON.stringify(body)).not.toContain(secret);
        }
    });

    it("reports an empty published history as distinct from an unconfigured connection", async () => {
        configureFresh(); reply(list([]));
        const response = await request();
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ found: false, studentName: student.name,
            totalFeedbacks: 0, feedbacks: [], message: "아직 공개된 수업 피드백이 없습니다." });
    });

    it("does not disclose the signed source URL of a PDF in the lookup response", async () => {
        configureFresh(); const page = fakeNotionPage();
        const blockId = "44444444-4444-4444-8444-444444444444";
        reply(list([page]));
        reply(list([block("heading_2", "학부모 공개 첨부"), { id: blockId, type: "pdf", pdf: {
            type: "file", file: { url: "https://s3.us-west-2.amazonaws.com/secure.notion-static.com/fake.pdf?fake-secret=not-for-client" },
        } }])); reply(page);
        const response = await request(); const body = await response.json();
        expect(response.status).toBe(200);
        const file = body.feedbacks[0].files[0];
        expect(file.url).toContain("/api/parent/feedback-pdf?"); expect(file.previewUrl).toBe(file.url);
        expect(file.url).toContain("blockId=" + blockId);
        expect(JSON.stringify(body)).not.toContain("fake-secret");
        expect(JSON.stringify(body)).not.toContain("amazonaws.com");
    });

    it.each([401, 403, 429, 500, 503])("does not fall back or return successful empty data for Notion HTTP %s", async status => {
        configureFresh(); mocks.fetch.mockResolvedValueOnce(new Response(null, { status }));
        const response = await request();
        expect(response.status).toBe(502); expect((await response.json()).code).toBe("FEEDBACK_UNAVAILABLE");
        expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });

    it("reports a timed-out detail request as 504, not an empty successful record", async () => {
        configureFresh(); reply(list([fakeNotionPage()]));
        mocks.fetch.mockRejectedValueOnce(new DOMException("fake timeout", "AbortError"));
        const response = await request();
        expect(response.status).toBe(504); expect((await response.json()).code).toBe("FEEDBACK_TIMEOUT");
    });

    it("does not return content if publication is withdrawn during reading", async () => {
        configureFresh(); const page = fakeNotionPage();
        reply(list([page])); reply(list([block("paragraph", "숨겨야 할 내용")]));
        reply(fakeNotionPage({ properties: { ...page.properties, "학부모 공개": { type: "checkbox", checkbox: false } } }));
        const response = await request();
        expect(response.status).toBe(409);
        const body = await response.json(); expect(body.code).toBe("FEEDBACK_CHANGED"); expect(body).not.toHaveProperty("feedbacks");
    });

    it("reports invalid Notion list structure rather than pretending there are no records", async () => {
        configureFresh(); reply({ results: null });
        const response = await request();
        expect(response.status).toBe(502); expect((await response.json()).code).toBe("FEEDBACK_INVALID");
    });

    it("does not return partial success when a later record's detail fails", async () => {
        configureFresh(); const first = fakeNotionPage();
        reply(list([first, fakeNotionPage({ id: fakeOtherStudentId })]));
        reply(list([block("heading_2", "배운 내용"), block("paragraph", "부분 성공으로 표시하면 안 됨")])); reply(first);
        mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
        const response = await request();
        expect(response.status).toBe(502);
        const body = await response.json(); expect(body).not.toHaveProperty("feedbacks");
        expect(JSON.stringify(body)).not.toContain("부분 성공으로 표시하면 안 됨");
    });

    it("preserves the legacy unavailable response", async () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy"); vi.stubEnv("NOTION_API_KEY", "");
        const response = await request();
        expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: "서비스 일시 중단" });
        expect(mocks.canParentSessionReadStudent).toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    });
});
