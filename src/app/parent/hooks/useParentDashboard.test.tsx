import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PARENT_DASH_CACHE_KEY, PARENT_STUDENT_KEY } from "@/lib/parent-client-auth";
import { createParentDashboardFixture } from "@/features/growth-v2/__tests__/helpers/parent-dashboard-fixture";
import { useParentDashboard } from "./useParentDashboard";

describe("학부모 현황 데이터 오류 구분", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        localStorage.setItem(PARENT_STUDENT_KEY, "가짜학생");
        fetchMock.mockReset();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => vi.unstubAllGlobals());

    it("HTTP 오류를 정상 데이터나 학생 없음으로 저장하지 않고 재시도한다", async () => {
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "가짜 서버 오류" }), { status: 503 }));
        const { result } = renderHook(() => useParentDashboard());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toMatch(/불러오지 못했습니다/);
        expect(result.current.data).toBeNull();
        expect(sessionStorage.getItem(PARENT_DASH_CACHE_KEY)).toBeNull();

        const data = createParentDashboardFixture();
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(data), { status: 200 }));
        await act(async () => { await result.current.refresh(); });
        expect(result.current.error).toBeNull();
        expect(result.current.data).toEqual(data);
        expect(fetchMock).toHaveBeenLastCalledWith("/api/parent/v2/dashboard?name=%EA%B0%80%EC%A7%9C%ED%95%99%EC%83%9D", expect.objectContaining({ cache: "no-store" }));
    });

    it("캐시 갱신 실패 시 이전 정상 기록을 보존하고 오류를 알린다", async () => {
        const data = createParentDashboardFixture({ xp: { total: 120, today: 10, weekly: [] } });
        const cache = JSON.stringify({ data, name: "가짜학생", ts: Date.now() });
        sessionStorage.setItem(PARENT_DASH_CACHE_KEY, cache);
        fetchMock.mockRejectedValueOnce(new Error("가짜 연결 오류"));
        const { result } = renderHook(() => useParentDashboard());

        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.data).toEqual(data);
        expect(sessionStorage.getItem(PARENT_DASH_CACHE_KEY)).toBe(cache);
    });

    it("정상 빈 학습 기록을 실패로 처리하지 않는다", async () => {
        const data = createParentDashboardFixture();
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(data), { status: 200 }));
        const { result } = renderHook(() => useParentDashboard());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toBeNull();
        expect(result.current.data?.learningAccountLinked).toBe(true);
        expect(result.current.data?.courses).toEqual([]);
    });

    it("잘못된 성공 응답과 과거 오류 캐시를 정상 현황으로 사용하지 않는다", async () => {
        sessionStorage.setItem(PARENT_DASH_CACHE_KEY, JSON.stringify({ data: { error: "가짜 오류" }, name: "가짜학생", ts: Date.now() }));
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ found: true, student: {} }), { status: 200 }));
        const { result } = renderHook(() => useParentDashboard());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toMatch(/불러오지 못했습니다/);
        expect(result.current.data).toBeNull();
    });

    it("형식이 잘못된 자동 진도는 0으로 바꾸지 않고 조회 오류로 알린다", async () => {
        const data = createParentDashboardFixture({
            courses: [{ courseId: "11", progress: 101, completedLessonsCount: -1, isCompleted: false, updatedAt: "2026-09-09" }],
        });
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(data), { status: 200 }));
        const { result } = renderHook(() => useParentDashboard());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toMatch(/불러오지 못했습니다/);
        expect(result.current.data).toBeNull();
    });
});
