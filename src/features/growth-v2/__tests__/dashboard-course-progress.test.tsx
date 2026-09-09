import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ eq: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ from: mocks.from }) }));
vi.mock("@/data/courses", () => ({ COURSES: [{ id: "fake-course", totalUnits: 4 }] }));
import { useDashboardCourseProgress } from "../student/useDashboardCourseProgress";

beforeEach(() => {
    mocks.eq.mockReset().mockResolvedValue({ data: [], error: null });
    mocks.from.mockReset().mockReturnValue({ select: () => ({ eq: mocks.eq }) });
});
afterEach(cleanup);

describe("대시보드 코스 진도 조회", () => {
    it("최초 실패와 재시도 실패를 0 진도로 표시하지 않는다", async () => {
        mocks.eq.mockResolvedValue({ data: null, error: { message: "가짜 오류" } });
        const { result } = renderHook(() => useDashboardCourseProgress("fake-a"));
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.hasLoaded).toBe(false);
        await act(async () => { await result.current.refresh(); });
        expect(result.current.hasLoaded).toBe(false);
        expect(result.current.error).not.toBeNull();
        mocks.eq.mockResolvedValueOnce({ data: [], error: null });
        await act(async () => { await result.current.refresh(); });
        expect(result.current.hasLoaded).toBe(true);
        expect(result.current.values).toEqual({});
        expect(result.current.error).toBeNull();
    });

    it("서버에 저장된 진도를 우선 표시하고 같은 학생 갱신 실패에는 이전 기록을 보존한다", async () => {
        mocks.eq.mockResolvedValueOnce({ data: [{ course_id: "fake-course", progress: 40, completed_lessons: ["a", "b"], is_completed: false }], error: null });
        const { result } = renderHook(() => useDashboardCourseProgress("fake-a"));
        await waitFor(() => expect(result.current.values["fake-course"]).toBe(40));
        mocks.eq.mockRejectedValueOnce(new Error("가짜 연결 오류"));
        await act(async () => { await result.current.refresh(); });
        expect(result.current.hasLoaded).toBe(true);
        expect(result.current.values["fake-course"]).toBe(40);
        expect(result.current.error).not.toBeNull();
    });

    it("계정이 바뀌면 이전 학생의 진도를 즉시 감추고 늦은 응답을 무시한다", async () => {
        let resolveOld!: (value: unknown) => void;
        mocks.eq.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
        const { result, rerender } = renderHook(({ id }) => useDashboardCourseProgress(id), { initialProps: { id: "fake-a" } });
        mocks.eq.mockResolvedValueOnce({ data: [{ course_id: "fake-course", progress: 25 }], error: null });
        rerender({ id: "fake-b" });
        expect(result.current.values).toEqual({});
        await waitFor(() => expect(result.current.values["fake-course"]).toBe(25));
        await act(async () => { resolveOld({ data: [{ course_id: "fake-course", progress: 100 }], error: null }); });
        expect(result.current.values["fake-course"]).toBe(25);
        expect(mocks.eq).toHaveBeenLastCalledWith("user_id", "fake-b");
    });

    it("알 수 없는 응답이나 범위를 벗어난 진도는 조회 오류다", async () => {
        mocks.eq.mockResolvedValueOnce({ data: [{ course_id: "fake-course", progress: 150 }], error: null });
        const { result } = renderHook(() => useDashboardCourseProgress("fake-a"));
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.hasLoaded).toBe(false);
        expect(result.current.error).not.toBeNull();
    });
});
