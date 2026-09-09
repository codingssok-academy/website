import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LearningDataNotice, LoginLearningPointsNotice } from "../student/LearningDataNotice";

describe("학습 기록 상태 안내", () => {
    it("XP 조회 실패는 0으로 단정하지 않고 재시도 버튼을 제공한다", async () => {
        const refresh = vi.fn().mockResolvedValue(undefined);
        const { rerender } = render(<LearningDataNotice loading={false} error="가짜 오류" hasLoaded={false} refresh={refresh} />);
        expect(screen.getByRole("alert")).toHaveTextContent("기록이 0이라는 뜻은 아닙니다.");
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "학습 XP 다시 시도" })); });
        expect(refresh).toHaveBeenCalledTimes(1);
        rerender(<LearningDataNotice loading={false} error="가짜 재시도 오류" hasLoaded={false} refresh={refresh} />);
        expect(screen.getByRole("button", { name: "학습 XP 다시 시도" })).toBeEnabled();
        rerender(<LearningDataNotice loading={false} error="가짜 오류" hasLoaded={true} refresh={refresh} />);
        expect(screen.getByRole("alert")).toHaveTextContent("이전에 확인한 기록");
    });

    it("정상 조회 뒤에는 안내를 숨기고 진행 중에는 로딩을 알린다", () => {
        const { rerender } = render(<LearningDataNotice loading error={null} hasLoaded={false} refresh={vi.fn()} />);
        expect(screen.getByRole("status")).toHaveTextContent("학습 XP 정보를 확인하고 있습니다.");
        rerender(<LearningDataNotice loading={false} error={null} hasLoaded refresh={vi.fn()} />);
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("로그인 학습 포인트는 실제 수업 출석과 구분하고 실패만 재시도한다", async () => {
        const retry = vi.fn().mockResolvedValue(undefined);
        const { rerender } = render(<LoginLearningPointsNotice loading={false} error="가짜 오류" checked={false} retry={retry} />);
        expect(screen.getByRole("alert")).toHaveTextContent("실제 수업의 월별 출석과는 별개");
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "로그인 학습 포인트 다시 시도" })); });
        expect(retry).toHaveBeenCalledTimes(1);
        rerender(<LoginLearningPointsNotice loading={false} error={null} checked retry={retry} />);
        expect(screen.getByRole("status")).toHaveTextContent("오늘 기록 확인 완료");
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });
});
