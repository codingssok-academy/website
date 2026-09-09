import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
    from: vi.fn(), read: vi.fn(), update: vi.fn(), updateEq: vi.fn(), updateRows: vi.fn(),
    insert: vi.fn(), insertRows: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ createClient: () => ({ from: mocks.from }) }));
import { useStudyProgress } from "@/hooks/useStudyProgress";
describe("fresh course progress", () => {
    beforeEach(() => {
        localStorage.clear();
        mocks.read.mockReset().mockResolvedValue({ data: { completed_lessons: [] }, error: null });
        const query = { eq: vi.fn(), maybeSingle: mocks.read };
        query.eq.mockReturnValue(query);
        mocks.updateRows.mockReset().mockResolvedValue({ data: [{ course_id: "course" }], error: null });
        mocks.insertRows.mockReset().mockResolvedValue({ data: [{ course_id: "course" }], error: null });
        const updateQuery = { eq: mocks.updateEq, select: mocks.updateRows };
        mocks.updateEq.mockReset().mockReturnValue(updateQuery);
        mocks.update.mockReset().mockReturnValue(updateQuery);
        mocks.insert.mockReset().mockReturnValue({ select: mocks.insertRows });
        mocks.from.mockReset().mockReturnValue({ select: () => query, update: mocks.update, insert: mocks.insert });
    });
    it("loads and saves the new DB table with completion percentage", async () => {
        mocks.read.mockResolvedValue({ data: { completed_lessons: ["one"] }, error: null });
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await waitFor(() => expect(result.current.completedUnits.has("one")).toBe(true));
        await act(async () => { await result.current.setUnitCompleted("two", true, 4); });
        expect(mocks.from).toHaveBeenCalledWith("user_course_progress");
        expect(mocks.from).not.toHaveBeenCalledWith("study_progress");
        expect(mocks.update).toHaveBeenCalledWith({ completed_lessons: ["one", "two"], progress: 50 });
        expect(mocks.updateEq.mock.calls).toEqual([["user_id", "fake-a"], ["course_id", "course"]]);
        expect(mocks.updateRows).toHaveBeenCalledWith("course_id");
        expect(mocks.insert).not.toHaveBeenCalled();
        expect(result.current.saveStatus).toBe("saved");
    });
    it("inserts a missing course using only allowed columns and verifies the saved row", async () => {
        mocks.updateRows.mockResolvedValue({ data: [], error: null });
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await act(async () => {});
        await act(async () => {
            expect(await result.current.setUnitCompleted("one", true, 4)).toEqual({
                savedToCloud: true, savedLocally: true,
            });
        });
        expect(mocks.update).toHaveBeenCalledWith({ completed_lessons: ["one"], progress: 25 });
        expect(mocks.insert).toHaveBeenCalledWith({
            user_id: "fake-a", course_id: "course", completed_lessons: ["one"], progress: 25,
        });
        expect(mocks.insertRows).toHaveBeenCalledWith("course_id");
        expect(result.current.saveStatus).toBe("saved");
    });
    it("retries the same scoped update once when another request creates the course", async () => {
        mocks.updateRows.mockResolvedValueOnce({ data: [], error: null });
        mocks.insertRows.mockResolvedValue({ data: null, error: { code: "23505" } });
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await act(async () => {});
        await act(async () => {
            expect(await result.current.setUnitCompleted("one", true, 4)).toEqual({ savedToCloud: true, savedLocally: true });
        });
        expect(mocks.update.mock.calls).toEqual([
            [{ completed_lessons: ["one"], progress: 25 }],
            [{ completed_lessons: ["one"], progress: 25 }],
        ]);
        expect(mocks.updateEq.mock.calls).toEqual([
            ["user_id", "fake-a"], ["course_id", "course"],
            ["user_id", "fake-a"], ["course_id", "course"],
        ]);
        expect(mocks.insert).toHaveBeenCalledTimes(1);
        expect(result.current.saveStatus).toBe("saved");
    });
    it("does not insert after an update permission error", async () => {
        mocks.updateRows.mockResolvedValue({ data: null, error: { code: "42501" } });
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await act(async () => {});
        await act(async () => {
            expect(await result.current.setUnitCompleted("one", true)).toEqual({ savedToCloud: false, savedLocally: true });
        });
        expect(mocks.insert).not.toHaveBeenCalled();
        expect(result.current.saveStatus).toBe("local");
    });
    it.each([
        ["insert permission error", { data: null, error: { code: "42501" } }, 1],
        ["insert returned no visible row", { data: [], error: null }, 1],
        ["race retry affected no visible row", { data: null, error: { code: "23505" } }, 2],
    ])("does not report cloud success when %s", async (_label, inserted, expectedUpdates) => {
        mocks.updateRows.mockResolvedValue({ data: [], error: null });
        mocks.insertRows.mockResolvedValue(inserted);
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await act(async () => {});
        await act(async () => {
            expect(await result.current.setUnitCompleted("one", true)).toEqual({ savedToCloud: false, savedLocally: true });
        });
        expect(mocks.update).toHaveBeenCalledTimes(expectedUpdates);
        expect(mocks.insert).toHaveBeenCalledTimes(1);
        expect(result.current.saveStatus).toBe("local");
    });
    it("does not merge another student's state when the account changes", async () => {
        mocks.read.mockResolvedValueOnce({ data: { completed_lessons: ["private-a"] }, error: null });
        const { result, rerender } = renderHook(({ id }) => useStudyProgress(id, "course"), { initialProps: { id: "fake-a" } });
        await waitFor(() => expect(result.current.completedUnits.has("private-a")).toBe(true));
        rerender({ id: "fake-b" });
        expect(result.current.completedUnits.size).toBe(0);
        await act(async () => {});
        expect(result.current.completedUnits.has("private-a")).toBe(false);
        await act(async () => { await result.current.setUnitCompleted("private-b", true); });
        expect(mocks.update).toHaveBeenCalledWith({ completed_lessons: ["private-b"] });
        expect(mocks.updateEq.mock.calls).toEqual([["user_id", "fake-b"], ["course_id", "course"]]);
    });
    it("does not import legacy unowned local progress", async () => {
        localStorage.setItem("codingssok_completed_course", '["unknown-owner"]');
        const { result } = renderHook(() => useStudyProgress(undefined, "course"));
        await act(async () => {});
        expect(result.current.completedUnits.size).toBe(0);
    });
    it("reports local-only storage when the server request throws", async () => {
        mocks.updateRows.mockRejectedValue(new Error("offline"));
        const { result } = renderHook(() => useStudyProgress("fake-a", "course"));
        await act(async () => {});
        await act(async () => {
            expect(await result.current.setUnitCompleted("one", true)).toEqual({ savedToCloud: false, savedLocally: true });
        });
        expect(result.current.saveStatus).toBe("local");
    });
});
