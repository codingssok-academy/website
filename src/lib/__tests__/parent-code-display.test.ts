import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { loadAdminParentCodeDisplay } from "../parent-code-display";

describe("server parent code display adapter", () => {
    beforeEach(() => vi.stubEnv("PARENT_CODE_DISPLAY_ENABLED", "true"));
    afterEach(() => vi.unstubAllEnvs());
    it("does not call the new RPC until display has been explicitly enabled", async () => {
        vi.stubEnv("PARENT_CODE_DISPLAY_ENABLED", "");
        const rpc = vi.fn();
        const result = await loadAdminParentCodeDisplay({ rpc } as never, { id: "fake-admin" });
        expect(rpc).not.toHaveBeenCalled();
        expect(result.codes.size).toBe(0);
        expect(result.warning).toContain("아직 준비 중");
    });
    it("never loads display codes without a server-authenticated actor", async () => {
        const rpc = vi.fn();
        for (const actor of [null, undefined, {}, "spoof", { id: 1 }]) {
            expect((await loadAdminParentCodeDisplay({ rpc } as never, actor)).codes.size).toBe(0);
        }
        expect(rpc).not.toHaveBeenCalled();
    });
    it("passes the verified actor to the admin-only RPC and accepts only five-digit strings", async () => {
        const rpc = vi.fn().mockResolvedValue({ data: [
            { student_id: "fake-a", code: "01234" },
            { student_id: "fake-b", code: "1234" },
            { student_id: "fake-c", code: 12345 },
            { student_id: "fake-d", code: "hash-string" },
        ], error: null });
        const result = await loadAdminParentCodeDisplay({ rpc } as never, { id: "fake-admin" });
        expect(rpc).toHaveBeenCalledWith("codingssok_admin_list_parent_code_display", { p_actor_id: "fake-admin" });
        expect([...result.codes]).toEqual([["fake-a", "01234"]]);
    });
    it.each(["PGRST202", "42883", "42501", "XX000"])("keeps code issuance usable and hides raw DB errors (%s)", async code => {
        const rpc = vi.fn().mockResolvedValue({ data: null, error: { code, message: "sensitive database diagnostic" } });
        const result = await loadAdminParentCodeDisplay({ rpc } as never, { id: "fake-admin" });
        expect(result.codes.size).toBe(0);
        expect(result.warning).toBeTruthy();
        expect(result.warning).not.toContain("sensitive");
    });
});
