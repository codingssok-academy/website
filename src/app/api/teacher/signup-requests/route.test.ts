import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), teacher: vi.fn(), rpc: vi.fn(), fresh: vi.fn(), client: vi.fn() }));
vi.mock("@/lib/student-access-codes", () => ({ usesHashedStudentAccessCodes: mocks.fresh }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/auth-teacher", () => ({ requireTeacher: mocks.teacher }));
import { GET, POST } from "./route";

function request(action: string) {
    return new NextRequest("http://localhost/api/teacher/signup-requests", {
        method: "POST",
        body: JSON.stringify({ userId: "11111111-1111-4111-8111-111111111111", action }),
    });
}

describe("signup approval error handling", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.teacher.mockResolvedValue({ ok: true, userId: "fake-teacher", role: "teacher" });
        mocks.admin.mockReturnValue({ rpc: mocks.rpc });
        mocks.client.mockResolvedValue({ rpc: mocks.rpc });
    });
    it("uses the administrator session for fresh approval, never the service client", async () => {
        mocks.fresh.mockReturnValue(true);
        mocks.teacher.mockResolvedValue({ ok: true, role: "admin" });
        mocks.rpc.mockResolvedValue({ error: null });
        expect((await POST(request("approve"))).status).toBe(200);
        expect(mocks.rpc).toHaveBeenCalledWith("growth_api_decide_signup", { p_user_id: "11111111-1111-4111-8111-111111111111", p_action: "approve" });
        expect(mocks.admin).not.toHaveBeenCalled();
    });
    it("blocks teachers from fresh global approval", async () => {
        mocks.fresh.mockReturnValue(true);
        expect((await POST(request("reject"))).status).toBe(403);
        expect((await GET()).status).toBe(403);
        expect(mocks.client).not.toHaveBeenCalled();
    });
    it("returns fresh pending requests", async () => {
        mocks.fresh.mockReturnValue(true);
        mocks.teacher.mockResolvedValue({ ok: true, role: "admin" });
        mocks.rpc.mockResolvedValue({ data: [{ id: "fake-student" }], error: null });
        expect(await (await GET()).json()).toEqual({ requests: [{ id: "fake-student" }], pendingCount: 1 });
        expect(mocks.admin).not.toHaveBeenCalled();
    });
    it.each(["approve", "reject"])("does not report success on %s database failure", async (action) => {
        mocks.rpc.mockResolvedValue({ error: { message: "private database detail", code: "42883" } });
        const response = await POST(request(action));
        expect(response.status).toBe(500);
        const body = await response.json();
        expect(body.success).toBeUndefined();
        expect(JSON.stringify(body)).not.toContain("private database detail");
    });
    it.each(["approve", "reject"])("reports success only when %s succeeds", async (action) => {
        mocks.rpc.mockResolvedValue({ error: null });
        const response = await POST(request(action));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ success: true, action });
        expect(mocks.rpc).toHaveBeenCalledWith(`${action}_student`, expect.objectContaining({ p_user_id: "11111111-1111-4111-8111-111111111111" }));
    });
    it("does not disguise missing configuration as an empty queue", async () => {
        mocks.admin.mockReturnValue(null);
        expect((await GET()).status).toBe(503);
    });
    it("blocks unauthenticated writes before database access", async () => {
        mocks.teacher.mockResolvedValue({ ok: false, response: NextResponse.json({ error: "login" }, { status: 401 }) });
        expect((await POST(request("approve"))).status).toBe(401);
        expect(mocks.admin).not.toHaveBeenCalled();
    });
    it("rejects an invalid action before database access", async () => {
        expect((await POST(request("delete"))).status).toBe(400);
        expect(mocks.admin).not.toHaveBeenCalled();
    });
});
