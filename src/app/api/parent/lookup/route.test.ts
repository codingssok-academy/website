import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createAdminClient: vi.fn(), createServerClient: vi.fn(), canParentSessionReadStudent: vi.fn(),
    rateLimit: vi.fn(), fetch: vi.fn(), reference: vi.fn(), database: vi.fn(), edge: vi.fn(), notionPages: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createServerClient }));
vi.mock("@/lib/parent-session-access", () => ({ canParentSessionReadStudent: mocks.canParentSessionReadStudent }));
vi.mock("@/lib/parent-code-reference", () => ({ findReferenceParentCode: mocks.reference }));
vi.mock("@/lib/postgres-admin", () => ({ hasDatabaseAdmin: mocks.database, canParentSessionReadStudentFromDatabase: vi.fn() }));
vi.mock("@/lib/parent-edge", () => ({ callParentPortalEdge: mocks.edge }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.rateLimit }));
vi.mock("@/lib/notion-feedback", () => ({ getNotionFeedbackHeaders: () => ({}), queryNotionFeedbackPagesByStudent: mocks.notionPages }));
import { GET } from "./route";
import { createParentSessionToken, PARENT_SESSION_COOKIE } from "@/lib/parent-session";
import { nativeFeedbackRow, nativeFeedbackStudent as student, nativeOtherStudentId } from "@/features/growth-v2/__tests__/helpers/native-feedback-fixture";

function builder(data: unknown, error: unknown = null) {
    const reply = { data, error };
    const chain = {
        select: vi.fn(), eq: vi.fn(), in: vi.fn(), limit: vi.fn(), order: vi.fn(), abortSignal: vi.fn(),
        maybeSingle: vi.fn(async () => reply), then: (resolve: (value: unknown) => unknown) => Promise.resolve(reply).then(resolve),
    };
    for (const method of [chain.select, chain.eq, chain.in, chain.limit, chain.order, chain.abortSignal]) method.mockReturnValue(chain);
    return chain;
}
function fixture(options: { students?: unknown; studentError?: unknown; records?: unknown; recordError?: unknown; checkedRecords?: unknown; checkedStudents?: unknown } = {}) {
    let studentReads = 0; let recordReads = 0;
    const queries: ReturnType<typeof builder>[] = [];
    const from = vi.fn((table: string) => {
        const query = table === "students"
            ? builder(studentReads++ > 0 && options.checkedStudents !== undefined ? options.checkedStudents : options.students ?? [student], options.studentError)
            : builder(recordReads++ > 0 && options.checkedRecords !== undefined ? options.checkedRecords : options.records ?? [nativeFeedbackRow()], options.recordError);
        queries.push(query); return query;
    });
    mocks.createAdminClient.mockReturnValue({ from });
    return { from, queries };
}
const token = (ids = [student.id], names = [student.name]) => createParentSessionToken({ studentId: ids[0], studentIds: ids, studentNames: names, parentName: student.name, studentVersions: Object.fromEntries(ids.map(id => [id, student.updated_at])) });
const request = (name = student.name, cookie = token()) => GET(new NextRequest("https://preview.invalid/api/parent/lookup?name=" + encodeURIComponent(name), { headers: { cookie: `${PARENT_SESSION_COOKIE}=${cookie}` } }));

describe("native parent feedback route", () => {
    beforeEach(() => {
        vi.resetAllMocks(); vi.stubGlobal("fetch", mocks.fetch);
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        vi.stubEnv("PARENT_SESSION_SECRET", "fake-unit-test-session-secret-only");
        for (const key of ["NOTION_API_KEY", "NOTION_FEEDBACK_DB_ID", "GROWTH_NOTION_API_KEY", "GROWTH_NOTION_FEEDBACK_DB_ID"]) vi.stubEnv(key, "");
        fixture();
        mocks.createServerClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } });
        mocks.canParentSessionReadStudent.mockResolvedValue(true);
        mocks.rateLimit.mockResolvedValue({ success: true });
    });
    afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it("reads signed child ID/public native fields with no Notion settings or calls", async () => {
        const { from, queries } = fixture();
        const response = await request(); const body = await response.json();
        expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(body).toMatchObject({ found: true, source: "native-growth", studentName: student.name, totalFeedbacks: 1 });
        expect(body.feedbacks[0]).toMatchObject({ contentLearned: "가짜 반복문 수업\n\n수업 요약\n가짜 수업 요약", files: [] });
        expect(queries[0].in).toHaveBeenCalledWith("id", [student.id]);
        expect(queries[0].eq).toHaveBeenCalledWith("status", "active");
        expect(from.mock.calls.map(([table]) => table)).toEqual(["students", "student_growth_records", "student_growth_records", "students"]);
        expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.notionPages).not.toHaveBeenCalled(); expect(mocks.edge).not.toHaveBeenCalled();
    });
    it.each(["", "forged.invalid-signature"])("rejects absent/forged session (%s)", async cookie => {
        const { from } = fixture(); expect((await request(student.name, cookie)).status).toBe(403); expect(from).not.toHaveBeenCalled();
    });
    it("rejects another child's name before DB access", async () => {
        const { from } = fixture(); expect((await request("다른가짜학생")).status).toBe(403); expect(from).not.toHaveBeenCalled();
    });
    it("rejects expired signed sessions", async () => {
        const cookie = token(); vi.spyOn(Date, "now").mockReturnValue(Date.now() + 13 * 60 * 60 * 1000);
        expect((await request(student.name, cookie)).status).toBe(403);
    });
    it.each([{ rows: [] }, { rows: [{ ...student, status: "deactivated" }] }, { rows: [{ ...student, id: nativeOtherStudentId }] }])("rejects missing/inactive/namesake records", async ({ rows }) => {
        const { from } = fixture({ students: rows }); expect((await request()).status).toBe(403); expect(from).not.toHaveBeenCalledWith("student_growth_records");
    });
    it("rejects ambiguous signed namesakes", async () => {
        fixture({ students: [student, { ...student, id: nativeOtherStudentId }] });
        expect((await request(student.name, token([student.id, nativeOtherStudentId]))).status).toBe(403);
    });
    it("fails safely when admin configuration is missing without legacy fallbacks", async () => {
        mocks.createAdminClient.mockReturnValue(null); const response = await request(); expect(response.status).toBe(503);
        expect((await response.json()).code).toBe("FEEDBACK_AUTH_UNAVAILABLE");
        expect(mocks.reference).not.toHaveBeenCalled(); expect(mocks.database).not.toHaveBeenCalled(); expect(mocks.edge).not.toHaveBeenCalled();
    });
    it("does not expose authorization DB diagnostics", async () => {
        fixture({ studentError: { message: "private diagnostic" } }); const response = await request(); expect(response.status).toBe(503);
        expect(JSON.stringify(await response.json())).not.toContain("private diagnostic");
    });
    it.each(["pending", "rejected"])("rejects %s staff", async approval_status => {
        mocks.createServerClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "fake-staff" } } }) }, from: () => builder({ role: "admin", approval_status }) });
        expect((await request(student.name, "")).status).toBe(403);
    });
    it("uses approved staff RLS scope twice before returning native feedback", async () => {
        const staffStudents = builder([student]);
        const from = vi.fn((table: string) => table === "profiles" ? builder({ role: "teacher", approval_status: "approved" }) : staffStudents);
        mocks.createServerClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "fake-staff" } } }) }, from });
        expect((await request(student.name, "")).status).toBe(200);
        expect(staffStudents.eq).toHaveBeenCalledWith("name", student.name); expect(staffStudents.limit).toHaveBeenCalledWith(2);
        expect(from.mock.calls.filter(([table]) => table === "students")).toHaveLength(2);
    });
    it("does not let approved staff bypass an empty RLS student scope", async () => {
        mocks.createServerClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "fake-staff" } } }) }, from: (table: string) => table === "profiles" ? builder({ role: "teacher", approval_status: "approved" }) : builder([]) });
        const { from } = fixture(); expect((await request(student.name, "")).status).toBe(403); expect(from).not.toHaveBeenCalledWith("student_growth_records");
    });
    it("rechecks active status before releasing the text", async () => {
        fixture({ checkedStudents: [{ ...student, status: "deactivated" }] }); const response = await request(); expect(response.status).toBe(403);
        expect(await response.json()).not.toHaveProperty("feedbacks");
    });
    it("distinguishes zero published records from lookup failure", async () => {
        fixture({ records: [] }); const response = await request(); expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ found: false, source: "native-growth", studentName: student.name, totalFeedbacks: 0, feedbacks: [], message: "아직 공개된 수업 피드백이 없습니다." });
    });
    it.each([{ records: null, recordError: { message: "private error" } }, { recordError: { message: "private timeout" } }])("returns no partial text on DB errors", async options => {
        fixture(options); const response = await request(); expect(response.status).toBe(503);
        const body = await response.json(); expect(body.code).toBe("FEEDBACK_UNAVAILABLE"); expect(body).not.toHaveProperty("feedbacks"); expect(JSON.stringify(body)).not.toContain("private");
    });
    it("does not leak internal notes or improvements even when extra fields are returned", async () => {
        fixture({ records: [nativeFeedbackRow({ improvements: "비공개 보완점", teacher_memo: "비공개 내부 메모" })] });
        const response = await request(); expect(response.status).toBe(200); expect(JSON.stringify(await response.json())).not.toContain("비공개");
    });
    it("withdrawn publication is 409 and the next request returns empty", async () => {
        fixture({ checkedRecords: [] }); const changed = await request(); expect(changed.status).toBe(409); expect(await changed.json()).not.toHaveProperty("feedbacks");
        fixture({ records: [] }); const empty = await request(); expect((await empty.json()).feedbacks).toEqual([]);
    });
    it("returns a bounded-history error instead of partial success", async () => {
        fixture({ records: Array.from({ length: 101 }, () => nativeFeedbackRow()) });
        const response = await request(); expect(response.status).toBe(503); expect((await response.json()).code).toBe("FEEDBACK_LIMIT");
    });
    it("uses no-store even on rate limiting and invalid inputs", async () => {
        mocks.rateLimit.mockResolvedValueOnce({ success: false });
        const limited = await request(); expect(limited.status).toBe(429); expect(limited.headers.get("Cache-Control")).toBe("no-store"); expect(mocks.createAdminClient).not.toHaveBeenCalled();
        const invalid = await request("a"); expect(invalid.status).toBe(400); expect(invalid.headers.get("Cache-Control")).toBe("no-store");
    });
    it("preserves the non-hashed legacy unavailable response", async () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy"); const response = await request(); expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "서비스 일시 중단" }); expect(mocks.canParentSessionReadStudent).toHaveBeenCalled();
    });
    it("preserves legacy Notion reading when configured outside hashed mode", async () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy"); vi.stubEnv("NOTION_API_KEY", "fake-legacy-key"); vi.stubEnv("NOTION_FEEDBACK_DB_ID", nativeOtherStudentId);
        mocks.notionPages.mockResolvedValue([{ id: "fake-notion-page", properties: { "피드백 상태": { status: { name: "완료" } } } }]);
        mocks.fetch.mockResolvedValue(Response.json({ results: [] }));
        const response = await request(); expect(response.status).toBe(200); expect((await response.json()).feedbacks[0].id).toBe("fake-notion-page");
        expect(mocks.notionPages).toHaveBeenCalledWith(student.name); expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });
});
