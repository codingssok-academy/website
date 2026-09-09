import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ParentLogoutButton from "./ParentLogoutButton";
import { PARENT_STUDENT_KEY, PARENT_VERIFIED_KEY } from "@/lib/parent-client-auth";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
describe("parent logout", () => {
    it("clears client auth and completes only after server cookie deletion", async () => {
        localStorage.setItem(PARENT_STUDENT_KEY, "가짜학생");
        localStorage.setItem(PARENT_VERIFIED_KEY, "true");
        const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
        vi.stubGlobal("fetch", fetcher);
        const done = vi.fn();
        render(<ParentLogoutButton onStart={vi.fn()} onComplete={done} />);
        fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
        await waitFor(() => expect(done).toHaveBeenCalledOnce());
        expect(localStorage.getItem(PARENT_STUDENT_KEY)).toBeNull();
        expect(localStorage.getItem(PARENT_VERIFIED_KEY)).toBeNull();
        expect(fetcher).toHaveBeenCalledWith("/api/parent/session", expect.objectContaining({ method: "DELETE" }));
    });
    it("does not claim completion when offline and offers retry", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
        const done = vi.fn();
        render(<ParentLogoutButton onStart={vi.fn()} onComplete={done} />);
        fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
        await screen.findByRole("alert");
        expect(screen.getByRole("button", { name: "로그아웃 재시도" })).toBeEnabled();
        expect(done).not.toHaveBeenCalled();
    });
});
