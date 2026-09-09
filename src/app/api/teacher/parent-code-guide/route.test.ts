import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ client: vi.fn(), admin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
import { POST } from "./route";
const id = "11111111-1111-4111-8111-111111111111";
const req = (code = "01234") => new NextRequest("https://example.invalid/api/teacher/parent-code-guide", {
    method: "POST", body: JSON.stringify({ name: "가짜학생", studentId: id, code }),
});
const profile = (role = "admin", approval_status = "approved") => ({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "fake-admin" } }, error: null }) },
    from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: { role, approval_status }, error: null }) })) })) })),
});
describe("read-only parent guide number verification", () => {
    beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed"); mocks.client.mockResolvedValue(profile()); });
    afterEach(() => vi.unstubAllEnvs());
    it("uses only the verification RPC, preserves leading zero, and returns no credential or cookie", async () => {
        const rpc = vi.fn().mockResolvedValue({ data: [{ student_id: id, student_status: "active" }], error: null });
        mocks.admin.mockReturnValue({ rpc });
        const res = await POST(req());
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true, verified: true });
        expect(res.headers.get("set-cookie")).toBeNull();
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(rpc).toHaveBeenCalledExactlyOnceWith("codingssok_verify_student_access_code", { p_student_name: "가짜학생", p_purpose: "parent_access", p_code: "01234" });
    });
    it.each([["teacher", "approved"], ["parent", "approved"], ["student", "approved"], ["admin", "pending"]])("blocks %s / %s before code lookup", async (role, status) => {
        mocks.client.mockResolvedValue(profile(role, status));
        expect((await POST(req())).status).toBe(403);
        expect(mocks.admin).not.toHaveBeenCalled();
    });
    it("blocks logged-out callers", async () => {
        mocks.client.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } });
        expect((await POST(req())).status).toBe(401);
        expect(mocks.admin).not.toHaveBeenCalled();
    });
    it.each([{ data: [] }, { data: [{ student_id: "another-student", student_status: "active" }] }, { data: [{ student_id: id, student_status: "deactivated" }] }])("rejects a mismatch or deactivated identity (%j)", async ({ data }) => {
        mocks.admin.mockReturnValue({ rpc: vi.fn().mockResolvedValue({ data, error: null }) });
        expect((await POST(req())).status).toBe(400);
    });
    it("rejects malformed numbers without lookup", async () => {
        expect((await POST(req("12x34"))).status).toBe(400);
        expect(mocks.admin).not.toHaveBeenCalled();
    });
});
