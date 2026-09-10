import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createAdminClient: vi.fn(),
    requireTeacher: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/auth-teacher", () => ({ requireTeacher: mocks.requireTeacher }));

import { DELETE, GET, PATCH } from "./route";

function request(body: unknown) {
    return new NextRequest("https://www.codingssok.com/api/teacher/student-accounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}

describe("student password administration in fresh database mode", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        mocks.requireTeacher.mockResolvedValue({ ok: true, userId: "teacher-user-id", role: "admin" });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each([false, true])("hides archived students and their linked profiles even when Auth lookup fails (%s)", async authFails => {
        const students = [
            { id: "fake-active", name: "가짜동명", status: "active", auth_user_id: "fake-active-account" },
            { id: "fake-pending", name: "가짜대기", status: "pending" },
            { id: "fake-deleted", name: "가짜동명", status: "deactivated", auth_user_id: "fake-deleted-account", profile_id: "fake-deleted-profile" },
            { id: "fake-profile-only", name: "가짜삭제둘", status: "deactivated", profile_id: "fake-profile-only-account" },
        ];
        const profiles = ["fake-active-account", "fake-deleted-account", "fake-deleted-profile", "fake-profile-only-account", "fake-real-orphan"]
            .map(id => ({ id, name: "가짜계정", display_name: "가짜계정", role: "student", approval_status: "approved" }));
        const update = vi.fn();
        const remove = vi.fn();
        const listUsers = vi.fn().mockResolvedValue(authFails
            ? { data: null, error: { message: "fake auth lookup unavailable" } }
            : { data: { users: profiles.map(profile => ({ id: profile.id })) }, error: null });
        mocks.createAdminClient.mockReturnValue({
            from: vi.fn((table: string) => table === "students"
                ? { select: vi.fn(() => ({ order: vi.fn().mockResolvedValue({ data: students, error: null }) })), update, delete: remove }
                : { select: vi.fn().mockResolvedValue({ data: profiles, error: null }), update, delete: remove }),
            rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
            auth: { admin: { listUsers } },
        });
        for (let refresh = 0; refresh < 2; refresh += 1) {
            const res = await GET();
            const body = await res.json();
            expect(res.status).toBe(200);
            expect(body.students.map((student: { id: string }) => student.id)).toEqual(["fake-active", "fake-pending", "fake-real-orphan"]);
            expect(body.stats).toMatchObject({ total: 2, linked: 1, unlinked: 1, approved: 1, pending: 1, deactivated: 0, orphan: 1 });
            expect(Boolean(body.warning)).toBe(authFails);
        }
        expect(update).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
    });

    it("uses fresh student columns when checking account unlinking and still protects the actor", async () => {
        const studentId = "11111111-1111-4111-8111-111111111111";
        const select = vi.fn((columns: string) => {
            if (columns.split(",").some(column => ["pin", "login_pin"].includes(column.trim()))) {
                throw new Error("Legacy secret columns do not exist in fresh mode");
            }
            return { eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({
                data: { id: studentId, auth_user_id: "teacher-user-id" }, error: null,
            }) })) };
        });
        const update = vi.fn();
        mocks.createAdminClient.mockReturnValue({ from: vi.fn(() => ({ select, update })) });
        const response = await DELETE(new NextRequest("https://example.test/api/teacher/student-accounts", {
            method: "DELETE", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ studentId }),
        }));
        expect(response.status).toBe(400);
        expect((await response.json()).error).toContain("current admin");
        expect(select).toHaveBeenCalledOnce();
        expect(update).not.toHaveBeenCalled();
    });

    it("updates Auth and the hash RPC without writing login_pin", async () => {
        const studentId = "11111111-1111-4111-8111-111111111111";
        const authUserId = "22222222-2222-4222-8222-222222222222";
        const student = {
            id: studentId,
            name: "테스트학생",
            school: null,
            grade: null,
            class: null,
            status: "active",
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
            auth_user_id: authUserId,
            profile_id: authUserId,
        };
        const maybeSingleStudent = vi.fn().mockResolvedValue({ data: student, error: null });
        const studentsOrder = vi.fn().mockResolvedValue({ data: [student], error: null });
        const studentUpdate = vi.fn();
        const studentSelect = vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: maybeSingleStudent })),
            order: studentsOrder,
        }));

        const profile = {
            id: authUserId,
            email: "student_test@codingssok.local",
            role: "student",
            name: "테스트학생",
            display_name: "테스트학생",
            approval_status: "approved",
        };
        const profileBuilder = {
            eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }) })),
            then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
                Promise.resolve({ data: [profile], error: null }).then(resolve, reject),
        };
        const rpc = vi.fn((name: string) => {
            if (name === "codingssok_list_student_access_code_status") {
                return Promise.resolve({
                    data: [{ student_id: studentId, student_login_issued: true, parent_access_issued: true }],
                    error: null,
                });
            }
            return Promise.resolve({ data: null, error: null });
        });
        const updateUserById = vi.fn().mockResolvedValue({ error: null });
        const admin = {
            rpc,
            from: vi.fn((table: string) => {
                if (table === "students") return { select: studentSelect, update: studentUpdate };
                if (table === "profiles") return { select: vi.fn(() => profileBuilder) };
                throw new Error(`unexpected table: ${table}`);
            }),
            auth: {
                admin: {
                    updateUserById,
                    listUsers: vi.fn().mockResolvedValue({
                        data: { users: [{ id: authUserId, email: profile.email }] },
                        error: null,
                    }),
                },
            },
        };
        mocks.createAdminClient.mockReturnValue(admin);

        const response = await PATCH(request({
            action: "studentLoginPin",
            studentId,
            loginPin: "2468",
        }));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.students[0].loginPin).toBeNull();
        expect(body.students[0].loginPinIssued).toBe(true);
        expect(rpc).toHaveBeenCalledWith("codingssok_issue_student_access_code", {
            p_student_id: studentId,
            p_purpose: "student_login",
            p_code: "2468",
        });
        expect(updateUserById).toHaveBeenCalledWith(authUserId, expect.objectContaining({ password: expect.any(String) }));
        expect(studentUpdate).not.toHaveBeenCalled();
    });
});
