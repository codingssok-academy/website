import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canParentSessionReadStudent } from "@/lib/parent-session-access";
import { resolveFreshDashboardStudent } from "@/features/growth-v2/parent/fresh-dashboard";
import { createParentSessionToken, verifyParentSessionToken } from "@/lib/parent-session";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), teacher: vi.fn(), client: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/auth-teacher", () => ({ requireTeacher: mocks.teacher }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ success: true }) }));
import { DELETE as deleteAccount, PATCH as updateAccount } from "@/app/api/teacher/student-accounts/route";
import { DELETE as deleteRoster, POST as register, PATCH as reissue } from "@/app/api/teacher/parent-codes/route";
import { POST as parentAuth } from "@/app/api/parent/auth/route";
import { POST as parentLogin } from "@/app/api/parent/session/route";

const id = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const newId = "33333333-3333-4333-8333-333333333333";
const authId = "44444444-4444-4444-8444-444444444444";
const oldVersion = "2026-09-01T01:00:00.000123+00:00";
const newVersion = "2026-09-10T01:00:00.000456+00:00";
type Row = Record<string, unknown>;
function fixture(status = "active", linked = true) {
    const tables: Record<string, Row[]> = {
        students: [{ id, name: "가짜학생", status, school: "가짜초", grade: "2", class: "공통", auth_user_id: linked ? authId : null, profile_id: linked ? authId : null, updated_at: oldVersion }],
        profiles: linked ? [{ id: authId, role: "student", approval_status: "approved", display_name: "가짜학생" }] : [],
        parent_student_links: [{ student_id: id, status: "active" }, { student_id: otherId, status: "active" }],
        student_growth_records: [{ id: "fake-record", student_id: id, text: "가짜 과거 기록" }],
    };
    const writes: Array<{ table: string; action: string; payload: Row }> = [];
    const from = vi.fn((table: string) => {
        const filters: Array<(row: Row) => boolean> = [];
        let action = "select"; let payload: Row = {};
        const execute = () => {
            let rows = (tables[table] || []).filter(row => filters.every(filter => filter(row)));
            if (action !== "select") {
                writes.push({ table, action, payload });
                if (action === "update") rows.forEach(row => Object.assign(row, payload, table === "students" ? { updated_at: newVersion } : {}));
                else if (action === "insert") { const row = { id: newId, updated_at: newVersion, ...payload }; (tables[table] ||= []).push(row); rows = [row]; }
                else throw new Error("Physical deletion is forbidden in this fixture");
            }
            return { data: rows.map(row => ({ ...row })), error: null };
        };
        const builder = {
            select: (_columns?: string) => { void _columns; return builder; },
            update: (value: Row) => { action = "update"; payload = value; return builder; },
            insert: (value: Row) => { action = "insert"; payload = value; return builder; },
            eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return builder; },
            in: (key: string, values: unknown[]) => { filters.push(row => values.includes(row[key])); return builder; },
            order: () => builder,
            limit: () => builder,
            maybeSingle: async () => { const result = execute(); return { ...result, data: result.data[0] || null }; },
            single: async () => { const result = execute(); return { ...result, data: result.data[0] || null }; },
            then: (resolve: (value: unknown) => unknown) => Promise.resolve(execute()).then(resolve),
        };
        return builder;
    });
    const rpc = vi.fn(async (_name: string, _payload?: Record<string, unknown>) => {
        void _name; void _payload;
        return { data: [], error: null as { message: string } | null };
    });
    const admin = { from, rpc, auth: { admin: { listUsers: vi.fn(async () => ({ data: { users: [] }, error: null })) } } };
    mocks.admin.mockReturnValue(admin);
    return { admin, tables, writes, rpc, from };
}
const request = (body: unknown) => new NextRequest("https://example.invalid/api/test", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const session = (versions: Record<string, string> = { [id]: oldVersion }) => verifyParentSessionToken(createParentSessionToken({ studentId: id, studentIds: [id, otherId], studentNames: ["가짜학생", "가짜형제"], parentName: "가짜학생", studentVersions: versions }))!;

describe("student withdrawal, parent access and re-registration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        mocks.teacher.mockResolvedValue({ ok: true, userId: "fake-admin", role: "admin" });
        mocks.client.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } });
    });
    afterEach(() => vi.unstubAllEnvs());

    it.each([true, false])("account deletion revokes both codes and only this child's parent links (linked=%s)", async linked => {
        const { tables, writes, rpc, admin } = fixture("active", linked);
        const before = session();
        expect(await canParentSessionReadStudent(admin as never, before, "가짜학생")).toBe(true);
        const response = await deleteAccount(request({ studentId: id }));
        expect(response.status).toBe(200);
        expect((await response.json()).students).toEqual([]);
        expect(tables.students[0]).toMatchObject({ status: "deactivated", auth_user_id: linked ? authId : null });
        expect(tables.parent_student_links).toEqual([{ student_id: id, status: "inactive" }, { student_id: otherId, status: "active" }]);
        expect(tables.student_growth_records).toHaveLength(1);
        expect(writes.every(write => ["students", "profiles", "parent_student_links"].includes(write.table))).toBe(true);
        for (const purpose of ["parent_access", "student_login"]) expect(rpc).toHaveBeenCalledWith("codingssok_revoke_student_access_code", { p_student_id: id, p_purpose: purpose });
        expect(await canParentSessionReadStudent(admin as never, before, "가짜학생")).toBe(false);
    });
    it("roster deletion and account deletion share the same parent revocation", async () => {
        const { tables } = fixture();
        expect((await deleteRoster(request({ name: "가짜학생", studentId: id }))).status).toBe(200);
        expect(tables.parent_student_links[0].status).toBe("inactive");
        expect(tables.profiles[0].approval_status).toBe("rejected");
    });
    it("account-ID-only requests also revoke a linked student's parent access", async () => {
        const { tables } = fixture();
        expect((await deleteAccount(request({ accountId: authId }))).status).toBe(200);
        expect(tables.students[0].status).toBe("deactivated");
        expect(tables.parent_student_links[0].status).toBe("inactive");
    });
    it.each([parentAuth, parentLogin])("binds newly authenticated parents to the actual student revision", async login => {
        const { rpc } = fixture();
        rpc.mockResolvedValue({ data: [{ student_id: id, student_status: "active" }] as never, error: null });
        const response = await login(request({ name: "가짜학생", pin: "12345" }));
        expect(response.status).toBe(200);
        const cookie = response.cookies.get("codingssok_parent_session")?.value;
        expect(verifyParentSessionToken(cookie)).toMatchObject({ studentVersions: { [id]: oldVersion } });
        expect(verifyParentSessionToken(cookie)).not.toHaveProperty("parentPin");
        expect(rpc).toHaveBeenCalledTimes(2);
    });
    it.each([parentAuth, parentLogin])("rejects a code revoked between initial verification and session issuance", async login => {
        const { rpc } = fixture();
        rpc.mockResolvedValueOnce({ data: [{ student_id: id, student_status: "active" }] as never, error: null })
            .mockResolvedValueOnce({ data: [], error: null });
        const response = await login(request({ name: "가짜학생", pin: "12345" }));
        expect(response.status).toBe(401);
        expect(verifyParentSessionToken(response.cookies.get("codingssok_parent_session")?.value)).toBeNull();
    });
    it("keeps partial failures visible and still attempts all revocations", async () => {
        const { rpc, tables } = fixture();
        rpc.mockImplementation(async (_name, payload) => ({ data: [], error: payload?.p_purpose === "parent_access" ? { message: "fake failure" } : null }));
        const response = await deleteAccount(request({ studentId: id }));
        expect(response.status).toBe(503);
        expect((await response.json()).error).toContain("일부 접속 해제");
        expect(tables.students[0].status).toBe("deactivated");
        expect(tables.parent_student_links[0].status).toBe("inactive");
        expect(rpc).toHaveBeenCalledWith("codingssok_revoke_student_access_code", { p_student_id: id, p_purpose: "student_login" });
    });
    it("protects teacher profiles before any write", async () => {
        const { tables, writes } = fixture(); tables.profiles[0].role = "teacher";
        expect((await deleteAccount(request({ studentId: id }))).status).toBe(400);
        expect(writes).toEqual([]);
    });
    it("requires an explicit choice for an archived namesake without changing records", async () => {
        const { writes } = fixture("deactivated");
        const response = await register(request({ name: "가짜학생", pin: "12345" }));
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ code: "REGISTRATION_CHOICE_REQUIRED", archivedStudents: [{ id }] });
        expect(writes).toEqual([]);
    });
    it("new start creates a new UUID and never copies old account or learning links", async () => {
        const { tables } = fixture("deactivated");
        expect((await register(request({ name: "가짜학생", pin: "12345", registrationMode: "new" }))).status).toBe(200);
        expect(tables.students[0]).toMatchObject({ id, status: "deactivated", auth_user_id: authId });
        expect(tables.students[1]).toMatchObject({ id: newId, status: "active" });
        expect(tables.students[1]).not.toHaveProperty("auth_user_id");
        expect(tables.student_growth_records[0].student_id).toBe(id);
    });
    it("restore preserves selected history but does not restore old parent sessions or sibling links", async () => {
        const { tables, admin } = fixture("deactivated");
        const oldSession = session();
        expect((await register(request({ name: "가짜학생", pin: "12345", registrationMode: "restore", studentId: id }))).status).toBe(200);
        expect(tables.students).toHaveLength(1);
        expect(tables.students[0]).toMatchObject({ id, status: "active", auth_user_id: authId });
        expect(tables.student_growth_records[0].student_id).toBe(id);
        expect(await canParentSessionReadStudent(admin as never, oldSession, "가짜학생")).toBe(false);
        const freshSession = session({ [id]: newVersion, [otherId]: oldVersion });
        expect(await canParentSessionReadStudent(admin as never, freshSession, "가짜학생")).toBe(true);
        expect(await resolveFreshDashboardStudent(admin as never, oldSession, "가짜학생", vi.fn())).toBeNull();
        expect((await resolveFreshDashboardStudent(admin as never, freshSession, "가짜학생", vi.fn()))?.id).toBe(id);
        tables.students.push({ id: otherId, name: "가짜형제", status: "active", updated_at: oldVersion });
        expect(await canParentSessionReadStudent(admin as never, freshSession, "가짜형제")).toBe(true);
    });
    it.each([{ registrationMode: "restore", studentId: otherId }, { action: "edit", studentId: id }])("rejects implicit or mismatched restoration", async payload => {
        const { writes } = fixture("deactivated");
        expect((await register(request({ name: "가짜학생", pin: "12345", ...payload }))).status).toBeGreaterThanOrEqual(400);
        expect(writes).toEqual([]);
    });
    it("status activation cannot bypass the re-registration choice", async () => {
        const { writes } = fixture("deactivated");
        expect((await updateAccount(request({ studentId: id, status: "approved" }))).status).toBe(409);
        expect(writes).toEqual([]);
    });
    it("requires a selected ID to reissue an ambiguous name", async () => {
        const { tables, writes } = fixture();
        tables.students.push({ ...tables.students[0], id: otherId, auth_user_id: null, profile_id: null });
        expect((await reissue(request({ name: "가짜학생", pin: "12345" }))).status).toBe(409);
        expect(writes).toEqual([]);
        expect((await reissue(request({ name: "가짜학생", pin: "12345", studentId: otherId }))).status).toBe(200);
        expect(tables.students[0].updated_at).toBe(oldVersion);
        expect(tables.students[1].updated_at).toBe(newVersion);
    });
    it("rejects older cookies without a bound student version", async () => {
        const { admin } = fixture();
        const oldSession = session({});
        expect(await canParentSessionReadStudent(admin as never, oldSession, "가짜학생")).toBe(false);
        expect(await resolveFreshDashboardStudent(admin as never, oldSession, "가짜학생", vi.fn())).toBeNull();
    });
});
