import { StrictMode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@/lib/xp-client", () => ({ checkAttendance: mocks.check }));
import { useLoginLearningPoints } from "../student/useLoginLearningPoints";

const success = { alreadyChecked: false, xp: 15, level: 1, delta: 15, duplicate: false, levelUp: false };
let sequence = 0;
let fakeId: string;
let now: number;

beforeEach(() => {
    mocks.check.mockReset().mockResolvedValue(success);
    localStorage.clear();
    fakeId = `fake-login-student-${++sequence}`;
    now = Date.parse("2026-09-09T16:00:00Z");
    vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("로그인 학습 포인트 확인", () => {
    it("KST 날짜와 학생별 성공기록으로 StrictMode 및 재방문을 중복 확인하지 않는다", async () => {
        const first = renderHook(() => useLoginLearningPoints(fakeId), { wrapper: StrictMode });
        await waitFor(() => expect(first.result.current.checked).toBe(true));
        expect(mocks.check).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(`codingssok_login_learning_points:${fakeId}`)).toBe("2026-09-10");
        expect(localStorage.getItem("codingssok_streak")).toBeNull();
        first.unmount();
        const second = renderHook(() => useLoginLearningPoints(fakeId));
        await waitFor(() => expect(second.result.current.checked).toBe(true));
        expect(mocks.check).toHaveBeenCalledTimes(1);
    });

    it("실패와 재시도 실패는 성공으로 남기지 않고 이후 재시도를 허용한다", async () => {
        mocks.check.mockRejectedValueOnce(new Error("가짜 오류")).mockRejectedValueOnce(new Error("가짜 재시도 오류"));
        const { result } = renderHook(() => useLoginLearningPoints(fakeId));
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(localStorage.getItem(`codingssok_login_learning_points:${fakeId}`)).toBeNull();
        await act(async () => { await result.current.retry(); });
        expect(result.current.checked).toBe(false);
        expect(result.current.error).not.toBeNull();
        await act(async () => { await result.current.retry(); });
        expect(result.current.checked).toBe(true);
        expect(result.current.error).toBeNull();
        expect(mocks.check).toHaveBeenCalledTimes(3);
    });

    it("계정 전환 뒤 이전 계정 응답을 새 상태나 저장기록에 반영하지 않는다", async () => {
        let resolveOld!: (value: typeof success) => void;
        mocks.check.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
        const { result, rerender } = renderHook(({ id }) => useLoginLearningPoints(id), { initialProps: { id: fakeId } });
        const nextId = `${fakeId}-next`;
        rerender({ id: nextId });
        await waitFor(() => expect(result.current.checked).toBe(true));
        await act(async () => { resolveOld(success); });
        expect(localStorage.getItem(`codingssok_login_learning_points:${fakeId}`)).toBeNull();
        expect(localStorage.getItem(`codingssok_login_learning_points:${nextId}`)).toBe("2026-09-10");
        expect(mocks.check).toHaveBeenLastCalledWith(nextId);
        expect(result.current.error).toBeNull();
    });

    it("KST 자정 이후 화면 복귀 시 새 날짜를 확인한다", async () => {
        const { result } = renderHook(() => useLoginLearningPoints(fakeId));
        await waitFor(() => expect(result.current.checked).toBe(true));
        now = Date.parse("2026-09-10T15:01:00Z");
        await act(async () => { window.dispatchEvent(new Event("focus")); });
        await waitFor(() => expect(localStorage.getItem(`codingssok_login_learning_points:${fakeId}`)).toBe("2026-09-11"));
        expect(mocks.check).toHaveBeenCalledTimes(2);
    });

    it("인증학생이 없으면 포인트 요청을 보내지 않는다", () => {
        const { result } = renderHook(() => useLoginLearningPoints(undefined));
        expect(result.current.loading).toBe(false);
        expect(result.current.checked).toBe(false);
        expect(mocks.check).not.toHaveBeenCalled();
    });
});
