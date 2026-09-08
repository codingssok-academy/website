import { act, renderHook } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { codeCacheKey } from "../student/code-cache-key";
import { readFileSync } from "node:fs";
const mocks = vi.hoisted(() => ({ user: { id: "fake-a" }, upsert: vi.fn(), from: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/lib/supabase", () => ({ createClient: () => ({ from: mocks.from }) }));
import { useCodeSave } from "@/hooks/useCodeSave";

describe("private code draft saving", () => {
    it("uses the existing direct message schema for mobile unread replies", () => {
        const source = readFileSync("src/app/dashboard/learning/MobileAppLayout.tsx", "utf8");
        expect(source).toContain('.from("direct_messages")');
        expect(source).toContain('.eq("receiver_id", user!.id)');
        expect(source).toContain('.eq("is_read", false)');
        expect(source).not.toContain('.from("messages")');
    });
    beforeEach(() => {
        vi.useFakeTimers(); localStorage.clear(); mocks.user = { id: "fake-a" };
        mocks.upsert.mockReset().mockResolvedValue({ error: null });
        mocks.from.mockReset().mockReturnValue({ upsert: mocks.upsert });
    });
    afterEach(() => { vi.useRealTimers(); });
    it("separates user, language, and context without delimiter collisions", () => {
        const keys = [codeCacheKey("fake-a", "x:y", "z"), codeCacheKey("fake-a", "x", "y:z"), codeCacheKey("fake-b", "x:y", "z"), codeCacheKey(undefined, "x:y", "z")];
        expect(new Set(keys).size).toBe(4);
    });
    it("stores an intentionally empty program in the scoped cache and server", async () => {
        const { result, unmount } = renderHook(() => useCodeSave("lesson:1", "python"));
        act(() => result.current.save(""));
        await act(() => vi.advanceTimersByTimeAsync(1500));
        expect(localStorage.getItem(codeCacheKey("fake-a", "lesson:1", "python"))).toBe("");
        expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "fake-a", code: "" }), expect.anything());
        unmount();
    });
    it("flushes pending edits when navigating away", async () => {
        const { result, unmount } = renderHook(() => useCodeSave("lesson:1", "python"));
        act(() => result.current.save("print(1)"));
        await act(async () => unmount());
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
        expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "fake-a", code: "print(1)" }), expect.anything());
    });
    it("does not skip another student's identical code and keeps pending ownership", async () => {
        const { result, rerender, unmount } = renderHook(() => useCodeSave("lesson:1", "python"));
        act(() => result.current.save("print(1)"));
        mocks.user = { id: "fake-b" };
        await act(async () => rerender());
        expect(mocks.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: "fake-a" }), expect.anything());
        act(() => result.current.save("print(1)"));
        await act(() => vi.advanceTimersByTimeAsync(1500));
        expect(mocks.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: "fake-b" }), expect.anything());
        unmount();
    });
});
