import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), upsert: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ createClient: () => ({ from: mocks.from }) }));
import { useStudyProgress } from "@/hooks/useStudyProgress";
describe("fresh course progress", () => {
    beforeEach(() => {
        localStorage.clear();
        mocks.upsert.mockReset().mockResolvedValue({ error: null });
        mocks.read.mockReset().mockResolvedValue({ data: { completed_lessons: [] }, error: null });
        const query = { eq: vi.fn(), maybeSingle: mocks.read };
        query.eq.mockReturnValue(query);
        mocks.from.mockReset().mockReturnValue({ select: () => query, upsert: mocks.upsert });
    });
    it("loads and saves the new DB table with completion percentage", async () => {
        mocks.read.mockResolvedValue({ data: { completed_lessons: ["one"] }, error: null });
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await waitFor(() => expect(result.current.completedUnits.has("one")).toBe(true));
        await act(async () => { await result.current.setUnitCompleted("two", true, 4); });
        expect(mocks.from).toHaveBeenCalledWith("user_course_progress");
        expect(mocks.from).not.toHaveBeenCalledWith("study_progress");
        expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "fake-a", completed_lessons: ["one", "two"], progress: 50 }), expect.anything());
        expect(result.current.saveStatus).toBe("saved");
    });
    it("does not merge another student's state when the account changes", async () => {
        mocks.read.mockResolvedValueOnce({ data: { completed_lessons: ["private-a"] }, error: null });
        const { result, rerender } = renderHook(({ id }) => useStudyProgress(id, "course"), { initialProps: { id: "fake-a" } });
        await waitFor(() => expect(result.current.completedUnits.has("private-a")).toBe(true));
        rerender({ id: "fake-b" });
        expect(result.current.completedUnits.size).toBe(0);
        await act(async () => {});
        expect(result.current.completedUnits.has("private-a")).toBe(false);
    });
    it("does not import legacy unowned local progress", async () => {
        localStorage.setItem("codingssok_completed_course", '["unknown-owner"]');
        const { result } = renderHook(() => useStudyProgress(undefined, "course"));
        await act(async () => {});
        expect(result.current.completedUnits.size).toBe(0);
    });
    it("reports local-only storage when the server request throws", async () => {
        mocks.upsert.mockRejectedValue(new Error("offline"));
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await act(async () => {});
        await act(async () => {
            expect(await result.current.setUnitCompleted("one", true)).toEqual({ savedToCloud: false, savedLocally: true });
        });
        expect(result.current.saveStatus).toBe("local");
    });
});
