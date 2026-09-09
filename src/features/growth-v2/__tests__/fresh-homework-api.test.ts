import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), legacyClient: vi.fn(), adminClient: vi.fn(), requireTeacher: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase", () => ({ createClient: mocks.legacyClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.adminClient }));
vi.mock("@/lib/auth-teacher", () => ({ requireTeacher: mocks.requireTeacher }));

import { GET, PATCH, POST } from "@/app/api/homework/route";
import { GET as getCompletions, POST as complete } from "@/app/api/homework/complete/route";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const AUTH_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AUTH_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STAFF = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const HW = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
type Row = Record<string, unknown>;
type DbError = { code?: string; message?: string };

function homework(id = HW, studentId = A): Row {
    return { id, student_id: studentId, student_name: studentId === A ? "가짜학생가" : "가짜학생나",
        title: "가짜 숙제", description: "가짜 설명", content_type: "text", content_url: null,
        due_date: "2026-09-30", assigned_by: STAFF, assigned_at: "2026-09-09T00:00:00.000Z", status: "pending", completed_at: null };
}

function fixture(role: "student" | "teacher" | "admin" = "student") {
    const userId = role === "student" ? AUTH_A : STAFF;
    const state = {
        role: role as string, approval: "approved", signedIn: true, visible: [A, B], canManage: true,
        nullTables: [] as string[], errors: {} as Record<string, DbError>, rpcError: null as DbError | null,
        rpcData: undefined as Row | null | undefined,
        students: [
            { id: A, name: "가짜학생가", auth_user_id: AUTH_A, status: "active" },
            { id: B, name: "가짜학생나", auth_user_id: AUTH_B, status: "active" },
        ] as Row[],
        homeworks: [homework(), homework("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", B)],
        completions: [{ homework_ref: HW, student_id: A, completed_at: "2026-09-09T01:00:00.000Z" }],
    };
    const log: { table: string; filters: [string, unknown][]; action: string; payload?: Row }[] = [];
    function from(table: string) {
        const entry = { table, filters: [] as [string, unknown][], action: "select", payload: undefined as Row | undefined };
        log.push(entry);
        let single = false;
        let start = 0;
        let end = Infinity;
        const query = {
            select: vi.fn(() => query),
            eq: vi.fn((key: string, value: unknown) => { entry.filters.push([key, value]); return query; }),
            gt: vi.fn(() => query),
            order: vi.fn(() => query),
            limit: vi.fn((count: number) => { end = count; return query; }),
            range: vi.fn((first: number, last: number) => { start = first; end = last + 1; return query; }),
            abortSignal: vi.fn(() => query),
            single: vi.fn(() => { single = true; return query; }),
            maybeSingle: vi.fn(() => { single = true; return query; }),
            insert: vi.fn((payload: Row) => { entry.action = "insert"; entry.payload = payload; single = true; return query; }),
            then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
                return Promise.resolve().then(() => {
                    if (state.errors[table]) return { data: null, error: state.errors[table] };
                    if (state.nullTables.includes(table)) return { data: null, error: null };
                    if (table === "profiles") return { data: { role: state.role, approval_status: state.approval }, error: null };
                    if (entry.action === "insert") {
                        const row = { ...homework(), ...entry.payload };
                        state.homeworks.push(row);
                        return { data: row, error: null };
                    }
                    let rows: Row[] = table === "students" ? state.students
                        : table === "student_homework" ? state.homeworks : state.completions;
                    rows = rows.filter(row => state.visible.includes(String(table === "students" ? row.id : row.student_id)));
                    rows = rows.filter(row => entry.filters.every(([key, value]) => row[key] === value)).slice(start, end);
                    return { data: single ? rows[0] ?? null : rows, error: null };
                }).then(resolve, reject);
            },
        };
        return query;
    }
    const rpc = vi.fn((name: string, args: Row) => ({
        abortSignal: vi.fn(async () => {
            if (state.rpcError) return { data: null, error: state.rpcError };
            if (name === "codingssok_can_manage_student") return { data: state.canManage, error: null };
            if (state.rpcData !== undefined) return { data: state.rpcData, error: null };
            const row = state.homeworks.find(row => row.id === args.p_homework_id);
            if (!row) return { data: null, error: { code: "42501" } };
            row.status = args.p_status;
            row.completed_at = args.p_status === "completed" ? "2026-09-09T01:00:00.000Z" : null;
            return { data: row, error: null };
        }),
    }));
    mocks.createClient.mockResolvedValue({ from, rpc, auth: { getUser: vi.fn(async () => ({ data: { user: state.signedIn ? { id: userId } : null }, error: null })) } });
    return { state, log, rpc, userId };
}

function request(method = "GET", body?: unknown, query = "") {
    return new NextRequest(`http://localhost/api/homework${query ? `?${query}` : ""}`, {
        method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
});
afterEach(() => vi.unstubAllEnvs());

describe("fresh homework identity and reads", () => {
    it("scopes students to the session's canonical student ID and preserves UI fields", async () => {
        const { log } = fixture();
        const response = await GET(request("GET", undefined, `user_id=${AUTH_A}&student_name=${encodeURIComponent("가짜학생가")}`));
        const body = await response.json();
        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(body.homeworks).toEqual([homework()]);
        expect(body).toMatchObject({ source: "native-growth", freshMode: true, pendingCount: 1, truncated: false });
        expect(log.find(item => item.table === "students")?.filters).toContainEqual(["auth_user_id", AUTH_A]);
        expect(log.find(item => item.table === "student_homework")?.filters).toContainEqual(["student_id", A]);
        expect(mocks.legacyClient).not.toHaveBeenCalled();
        expect(mocks.adminClient).not.toHaveBeenCalled();
    });

    it.each([`user_id=${AUTH_B}`, `student_id=${B}`, `student_name=${encodeURIComponent("가짜학생나")}`])("denies another student selected by %s", async query => {
        const { log } = fixture();
        expect((await GET(request("GET", undefined, query))).status).toBe(403);
        expect(log.some(item => item.table === "student_homework")).toBe(false);
    });

    it("refuses unapproved and unauthenticated accounts", async () => {
        const { state } = fixture();
        state.approval = "pending";
        expect((await GET(request())).status).toBe(403);
        state.signedIn = false;
        expect((await GET(request())).status).toBe(401);
    });

    it("rejects a stale browser account ID", async () => {
        fixture();
        expect((await GET(request("GET", undefined, `expected_user_id=${AUTH_B}`))).status).toBe(409);
    });

    it("rejects an ambiguous name but accepts a canonical UUID for staff", async () => {
        const { state } = fixture("admin");
        state.students[1].name = "가짜학생가";
        expect((await GET(request("GET", undefined, `student_name=${encodeURIComponent("가짜학생가")}`))).status).toBe(409);
        expect((await GET(request("GET", undefined, `student_id=${A}`))).status).toBe(200);
    });

    it.each([`student_id=${A}`, `user_id=${AUTH_A}`, ""])("accepts a spaced name when the student's identity is already scoped: %s", async selector => {
        const { state } = fixture();
        state.students[0].name = "Alex 테스트";
        const response = await GET(request("GET", undefined, `${selector}${selector ? "&" : ""}student_name=${encodeURIComponent("Alex 테스트")}`));
        expect(response.status).toBe(200);
        expect((await response.json()).homeworks[0].student_id).toBe(A);
    });

    it("accepts a spaced roster name on UUID-selected teacher creation but still rejects a different name", async () => {
        const { state } = fixture("teacher");
        state.students[0].name = "Alex 테스트";
        const input = { student_id: A, student_name: "Alex 테스트", title: "가짜 숙제" };
        expect((await POST(request("POST", input))).status).toBe(200);
        expect((await POST(request("POST", { ...input, student_name: "가짜다른학생" }))).status).toBe(403);
    });

    it("does not allow a teacher to select an unassigned student", async () => {
        const { state, rpc } = fixture("teacher");
        state.canManage = false;
        expect((await GET(request("GET", undefined, `student_id=${A}`))).status).toBe(403);
        expect(rpc).toHaveBeenCalledWith("codingssok_can_manage_student", { p_student_id: A });
    });

    it("reports missing-table/read failures instead of pretending there are no homeworks", async () => {
        const { state } = fixture();
        state.errors.student_homework = { code: "PGRST204", message: "private schema cache detail" };
        const response = await GET(request());
        expect(response.status).toBe(503);
        const body = await response.json();
        expect(body).not.toHaveProperty("homeworks");
        expect(JSON.stringify(body)).not.toContain("private");
    });

    it("uses bounded pages and states that counts cover only the returned page", async () => {
        const { state } = fixture();
        state.homeworks = Array.from({ length: 51 }, (_, index) => homework(`${String(index).padStart(8, "0")}-1111-4111-8111-111111111111`));
        const first = await (await GET(request())).json();
        expect(first.homeworks).toHaveLength(50);
        expect(first).toMatchObject({ truncated: true, nextOffset: 50, countScope: "returned_page" });
        const last = await (await GET(request("GET", undefined, "offset=50"))).json();
        expect(last.homeworks).toHaveLength(1);
        expect(last).toMatchObject({ truncated: false, nextOffset: null });
    });

    it.each(["since=not-a-date", "since=2026-02-30T00:00:00Z", "offset=-1", "pending=maybe"])("validates %s", async query => {
        fixture();
        expect((await GET(request("GET", undefined, query))).status).toBe(400);
    });
});

describe("fresh homework writes", () => {
    it("creates with user RLS and only permitted columns; database owns actor/name/status", async () => {
        const { log } = fixture("teacher");
        const response = await POST(request("POST", { student_id: A, student_name: "가짜학생가", title: "가짜 숙제", assigned_by: AUTH_B, status: "completed" }));
        expect(response.status).toBe(200);
        expect(log.find(entry => entry.action === "insert")?.payload).toEqual({
            student_id: A, title: "가짜 숙제", description: null, content_type: "text", content_url: null, due_date: null,
        });
        expect(mocks.adminClient).not.toHaveBeenCalled();
    });

    it("does not allow students to create homework", async () => {
        const { log } = fixture();
        expect((await POST(request("POST", { student_id: A, title: "가짜 숙제" }))).status).toBe(403);
        expect(log.some(entry => entry.action === "insert")).toBe(false);
    });

    it.each([
        { title: " " }, { title: "x".repeat(201) }, { description: [] }, { content_type: "unexpected" },
        { content_url: 123 }, { content_url: "javascript:alert(1)" }, { content_url: "https://user:pass@example.test/a" },
        { due_date: "2026-02-30" }, { due_date: "not-a-date" },
    ])("rejects invalid creation inputs %j", async invalid => {
        const { log } = fixture("admin");
        expect((await POST(request("POST", { student_id: A, title: "가짜 숙제", ...invalid }))).status).toBe(400);
        expect(log.some(entry => entry.action === "insert")).toBe(false);
    });

    it("rejects malformed JSON rather than throwing an unhandled error", async () => {
        fixture("admin");
        const response = await POST(new NextRequest("http://localhost/api/homework", { method: "POST", body: "{" }));
        expect(response.status).toBe(400);
    });

    it("allows student completion through the status RPC and supports an idempotent retry", async () => {
        const { rpc, log } = fixture();
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const response = await PATCH(request("PATCH", { id: HW, status: "completed" }));
            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({ success: true, homework: { id: HW, status: "completed" } });
        }
        expect(rpc).toHaveBeenCalledWith("growth_api_set_homework_status", { p_homework_id: HW, p_status: "completed" });
        expect(log.some(entry => entry.action === "update")).toBe(false);
    });

    it("blocks completion of another student's homework even with a forged name", async () => {
        const { rpc } = fixture();
        expect((await complete(request("POST", { ref: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", student_name: "가짜학생가" }))).status).toBe(403);
        expect(rpc).not.toHaveBeenCalled();
    });

    it.each(["pending", "overdue"])("does not let students set status %s", async status => {
        const { rpc } = fixture();
        expect((await PATCH(request("PATCH", { id: HW, status }))).status).toBe(403);
        expect(rpc).not.toHaveBeenCalled();
    });

    it("never accepts a Notion ref in fresh mode", async () => {
        const { rpc } = fixture("admin");
        expect((await complete(request("POST", { ref: `notion-${HW}`, student_name: "가짜학생가" }))).status).toBe(400);
        expect(rpc).not.toHaveBeenCalled();
    });

    it("does not report success when the RPC is denied or returns no confirmed row", async () => {
        const { state } = fixture();
        state.rpcError = { code: "42501" };
        expect((await PATCH(request("PATCH", { id: HW }))).status).toBe(403);
        state.rpcError = null;
        state.rpcData = null;
        const response = await PATCH(request("PATCH", { id: HW }));
        expect(response.status).toBe(503);
        expect(await response.json()).not.toHaveProperty("success", true);
    });

    it("returns only authorized native completion refs and reports completion-read failures", async () => {
        const { state } = fixture();
        const response = await getCompletions(request());
        expect(await response.json()).toMatchObject({ refs: [HW], freshMode: true });
        state.errors.homework_completions = { code: "PGRST204" };
        expect((await getCompletions(request())).status).toBe(503);
    });
});
