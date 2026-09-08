import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLessonAnswerPersistence, useLessonSessionProgress } from "@/hooks/useLessonPersistence";
import { emptyLessonAnswer } from "@/lib/python-core-learning";
describe("lesson answer account separation", () => {
    const fetchMock = vi.fn();
    beforeEach(() => {
        vi.useFakeTimers(); localStorage.clear(); vi.stubGlobal("fetch", fetchMock);
        fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ answers: [] }) });
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
    it("resets missing answers instead of carrying the previous student's editor", async () => {
        const restore = vi.fn(); const answer = emptyLessonAnswer();
        const { rerender } = renderHook(({ id }) => useLessonAnswerPersistence({ enabled: true, userId: id, courseId: "fake", unitId: "one", pageId: "page", answer, onRestore: restore }), { initialProps: { id: "fake-a" } });
        await act(async () => {});
        restore.mockClear();
        rerender({ id: "fake-b" }); await act(async () => {});
        expect(restore).toHaveBeenCalledWith(expect.objectContaining({ codeAnswers: {}, quizAnswer: null }));
        await act(() => vi.advanceTimersByTimeAsync(650));
        const writes = fetchMock.mock.calls.filter(call => call[1]?.method === "POST");
        expect(JSON.parse(writes[0][1].body).expected_user_id).toBe("fake-b");
        expect(Object.keys(localStorage).every(key => key.includes("fake-b"))).toBe(true);
    });
    it("keeps failed reads in an error state until an actual save succeeds", async () => {
        fetchMock.mockResolvedValue({ ok: false, status: 503 });
        const { result } = renderHook(() => useLessonSessionProgress({ enabled: true, userId: "fake-a", courseId: "fake", unitId: "one" }));
        await act(async () => {});
        expect(result.current.status).toBe("error");
        await act(() => vi.advanceTimersByTimeAsync(650));
        expect(result.current.status).toBe("local");
    });
    it("hides old progress immediately when changing students", async () => {
        const { result, rerender } = renderHook(({ id }) => useLessonSessionProgress({ enabled: true, userId: id, courseId: "fake", unitId: "one" }), { initialProps: { id: "fake-a" } });
        await act(async () => {}); act(() => result.current.markPageVisited("private-a"));
        expect(result.current.progress.visitedPageIds).toContain("private-a");
        rerender({ id: "fake-b" });
        expect(result.current.ready).toBe(false); expect(result.current.progress.visitedPageIds).toEqual([]);
        await act(async () => {}); expect(result.current.progress.visitedPageIds).toEqual([]);
    });
});
