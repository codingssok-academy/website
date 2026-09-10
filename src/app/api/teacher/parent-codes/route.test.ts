import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createAdminClient: vi.fn(),
    createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));

import { DELETE, GET, POST, PATCH } from "./route";

function request(body: unknown) {
    return new NextRequest("https://www.codingssok.com/api/teacher/parent-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}

describe("parent code administration in fresh database mode", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        mocks.createClient.mockResolvedValue({
            auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
        });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("returns a newly issued code once but stores no plaintext student column", async () => {
        const studentId = "11111111-1111-4111-8111-111111111111";
        const student = {
            id: studentId,
            name: "테스트학생",
            school: null,
            grade: null,
            class: null,
            auth_user_id: null,
            profile_id: null,
            status: "active",
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
        };
        const studentUpdate = vi.fn((payload: Record<string, unknown>) => {
            const chain = { eq: vi.fn(), select: vi.fn(() => ({ single: vi.fn().mockResolvedValue({ data: { ...student, ...payload }, error: null }) })) };
            chain.eq.mockReturnValue(chain);
            return chain;
        });
        let selectCount = 0;
        const studentSelect = vi.fn(() => {
            selectCount += 1;
            if (selectCount === 1) return Promise.resolve({ data: [student], error: null });
            return { order: vi.fn().mockResolvedValue({ data: [student], error: null }) };
        });
        const rpc = vi.fn((name: string) => {
            if (name === "codingssok_list_student_access_code_status") {
                return Promise.resolve({
                    data: [{ student_id: studentId, student_login_issued: false, parent_access_issued: true }],
                    error: null,
                });
            }
            return Promise.resolve({ data: null, error: null });
        });
        const admin = {
            rpc,
            from: vi.fn((table: string) => {
                if (table !== "students") throw new Error(`unexpected table: ${table}`);
                return { select: studentSelect, update: studentUpdate };
            }),
        };
        mocks.createAdminClient.mockReturnValue(admin);

        const response = await PATCH(request({ name: "테스트학생", studentId, pin: "54321" }));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(body.issuedCode).toBe("54321");
        expect(body.secureMode).toBe(true);
        expect(body.rows[0].code).toBe("");
        expect(body.rows[0].codeIssued).toBe(true);
        expect(studentUpdate).toHaveBeenCalled();
        expect(studentUpdate.mock.calls[0][0]).not.toHaveProperty("pin");
        expect(rpc).toHaveBeenCalledWith("codingssok_issue_student_access_code", {
            p_student_id: studentId,
            p_purpose: "parent_access",
            p_code: "54321",
        });
    });

    it("returns an empty fresh roster without loading the legacy reference list", async () => {
        const select = vi.fn(() => ({ order: vi.fn().mockResolvedValue({ data: [], error: null }) }));
        const from = vi.fn(() => ({ select }));
        const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
        mocks.createAdminClient.mockReturnValue({ from, rpc });

        const response = await GET(new NextRequest("http://localhost:3000/api/teacher/parent-codes"));

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ success: true, secureMode: true, rows: [] });
        expect(from).toHaveBeenCalledTimes(1);
        expect(from).toHaveBeenCalledWith("students");
        expect(select).toHaveBeenCalledWith(expect.not.stringMatching(/\bpin\b/));
    });

    it("rejects legacy baseline seeding without any data writes in fresh mode", async () => {
        const from = vi.fn();
        const rpc = vi.fn();
        mocks.createAdminClient.mockReturnValue({ from, rpc });

        const response = await POST(request({ action: "seedBaseline" }));

        expect(response.status).toBe(400);
        expect(from).not.toHaveBeenCalled();
        expect(rpc).not.toHaveBeenCalled();
    });

    it("inserts a new roster student and only issues the parent code, without creating a login account", async () => {
        const studentId = "11111111-1111-4111-8111-111111111111";
        const student = { id: studentId, name: "가짜새학생", status: "active", auth_user_id: null, profile_id: null };
        const insert = vi.fn((payload: Record<string, unknown>) => {
            expect(payload).toBeDefined();
            return { select: vi.fn(() => ({ single: vi.fn().mockResolvedValue({ data: student, error: null }) })) };
        });
        const select = vi.fn()
            .mockResolvedValueOnce({ data: [], error: null })
            .mockReturnValueOnce({ order: vi.fn().mockResolvedValue({ data: [student], error: null }) });
        const from = vi.fn((table: string) => {
            expect(table).toBe("students");
            return { select, insert };
        });
        const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
        mocks.createAdminClient.mockReturnValue({ from, rpc });

        const response = await POST(request({ name: student.name, pin: "54321" }));

        expect(response.status).toBe(200);
        expect(insert).toHaveBeenCalledWith(expect.objectContaining({ name: student.name, status: "active" }));
        expect(insert.mock.calls[0][0]).not.toHaveProperty("auth_user_id");
        expect(insert.mock.calls[0][0]).not.toHaveProperty("pin");
        expect(from.mock.calls.every(([table]) => table === "students")).toBe(true);
        expect(rpc).toHaveBeenCalledWith("codingssok_issue_student_access_code", {
            p_student_id: studentId, p_purpose: "parent_access", p_code: "54321",
        });
        expect((await response.json()).rows[0].linked).toBe(false);
    });

    it.each(["admin", "teacher"])("protects a linked %s account from roster deletion", async role => {
        const authUserId = "22222222-2222-4222-8222-222222222222";
        const student = { id: "11111111-1111-4111-8111-111111111111", name: "가짜관리자", auth_user_id: authUserId, profile_id: authUserId };
        const update = vi.fn();
        const rpc = vi.fn();
        const profileIds = vi.fn().mockResolvedValue({ data: [{ role }], error: null });
        mocks.createAdminClient.mockReturnValue({
            rpc,
            from: vi.fn((table: string) => table === "students"
                ? { select: vi.fn().mockResolvedValue({ data: [student], error: null }), update }
                : { select: vi.fn(() => ({ in: profileIds })) }),
        });

        const response = await DELETE(request({ name: student.name }));

        expect(response.status).toBe(400);
        expect(profileIds).toHaveBeenCalledWith("id", [authUserId]);
        expect(update).not.toHaveBeenCalled();
        expect(rpc).not.toHaveBeenCalled();
    });

    it("refuses unauthenticated writes in production", async () => {
        vi.stubEnv("NODE_ENV", "production");
        const from = vi.fn();
        mocks.createAdminClient.mockReturnValue({ from });
        expect((await POST(request({ name: "가짜학생", pin: "54321" }))).status).toBe(401);
        expect(from).not.toHaveBeenCalled();
    });

    it("does not grant management access from a student name in fresh mode", async () => {
        vi.stubEnv("NODE_ENV", "production");
        mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "fake-student" } } }) } });
        const from = vi.fn((table: string) => {
            expect(table).toBe("profiles");
            return { select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: { role: "student" }, error: null }) })) })) };
        });
        mocks.createAdminClient.mockReturnValue({ from });
        expect((await POST(request({ name: "가짜학생", pin: "54321" }))).status).toBe(403);
        expect(from.mock.calls.every(([table]) => table === "profiles")).toBe(true);
    });

    it("reads numbers using only the authenticated actor and filters inactive students", async () => {
        vi.stubEnv("PARENT_CODE_DISPLAY_ENABLED", "true");
        vi.stubEnv("NODE_ENV", "production");
        mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "fake-real-admin" } } }) } });
        const rpc = vi.fn((name: string) => Promise.resolve({ data: name === "codingssok_list_student_access_code_status"
            ? ["fake-a", "fake-b"].map(student_id => ({ student_id, parent_access_issued: true }))
            : ["fake-a", "fake-b"].map(student_id => ({ student_id, code: "01234" })), error: null }));
        mocks.createAdminClient.mockReturnValue({ rpc, from: vi.fn((table: string) => table === "profiles"
            ? { select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: { role: "admin" }, error: null }) })) })) }
            : { select: vi.fn(() => ({ order: vi.fn().mockResolvedValue({ data: [
                { id: "fake-a", name: "가짜활성", status: "active" },
                { id: "fake-b", name: "가짜비활성", status: "deactivated" },
            ], error: null }) })) }) });
        const res = await GET(new NextRequest("https://example.invalid/api/teacher/parent-codes?p_actor_id=spoof"));
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        expect(rpc).toHaveBeenCalledWith("codingssok_admin_list_parent_code_display", { p_actor_id: "fake-real-admin" });
        expect(body.rows.map((row: { code: string }) => row.code)).toEqual(["01234"]);
    });

    it("removes only the selected namesake from the roster and keeps it absent after refresh", async () => {
        let students = [
            { id: "fake-first", name: "가짜동명", status: "active" },
            { id: "fake-second", name: "가짜동명", status: "active" },
            { id: "fake-pending", name: "가짜미발급", status: "pending" },
        ];
        const updateEq = vi.fn(async (_column: string, id: string) => {
            students = students.map(student => student.id === id ? { ...student, status: "deactivated" } : student);
            return { error: null };
        });
        const update = vi.fn(() => ({ eq: updateEq }));
        const physicalDelete = vi.fn();
        const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
        const select = vi.fn(() => Object.assign(Promise.resolve({ data: students, error: null }), {
            order: vi.fn().mockResolvedValue({ data: students, error: null }),
        }));
        mocks.createAdminClient.mockReturnValue({ rpc, from: vi.fn(() => ({ select, update, delete: physicalDelete })) });
        const deleted = await DELETE(request({ name: "가짜동명", studentId: "fake-second" }));
        expect(deleted.status).toBe(200);
        expect((await deleted.json()).rows.map((row: { id: string }) => row.id)).toEqual(["fake-first", "fake-pending"]);
        expect(updateEq).toHaveBeenCalledWith("id", "fake-second");
        expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "deactivated" }));
        for (const purpose of ["student_login", "parent_access"]) {
            expect(rpc).toHaveBeenCalledWith("codingssok_revoke_student_access_code", { p_student_id: "fake-second", p_purpose: purpose });
        }
        expect(physicalDelete).not.toHaveBeenCalled();
        expect(students).toHaveLength(3);
        const refreshed = await GET(new NextRequest("https://example.invalid/api/teacher/parent-codes"));
        expect((await refreshed.json()).rows.map((row: { id: string }) => row.id)).toEqual(["fake-first", "fake-pending"]);
    });

    it.each([
        { body: { name: "가짜동명" }, status: 409 },
        { body: { name: "가짜동명", studentId: "missing-id" }, status: 404 },
    ])("never guesses a deletion target ($status)", async ({ body, status }) => {
        const update = vi.fn();
        const rpc = vi.fn();
        mocks.createAdminClient.mockReturnValue({ rpc, from: vi.fn(() => ({
            select: vi.fn().mockResolvedValue({ data: [
                { id: "fake-first", name: "가짜동명" }, { id: "fake-second", name: "가짜동명" },
            ], error: null }), update,
        })) });
        expect((await DELETE(request(body))).status).toBe(status);
        expect(update).not.toHaveBeenCalled();
        expect(rpc).not.toHaveBeenCalled();
    });
});
