import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { COURSES } from "@/data/courses";
import { ParentLearningProgress, PARENT_COURSE_TITLES } from "../parent/ParentLearningProgress";
import { createParentDashboardFixture } from "./helpers/parent-dashboard-fixture";

describe("학부모 자동 학습 현황", () => {
    it("과정 이름은 현행 커리큘럼과 일치한다", () => {
        expect(PARENT_COURSE_TITLES).toEqual(Object.fromEntries(COURSES.map(course => [course.id, course.title])));
    });

    it("가짜 과정의 진도와 완료 단원을 선생님 평가와 구분해 표시한다", () => {
        render(<ParentLearningProgress data={createParentDashboardFixture({
            xp: { total: 1250, today: 30, weekly: [] },
            courses: [
                { courseId: "11", progress: 40, completedLessonsCount: 6, isCompleted: false, updatedAt: "2026-09-08T16:00:00Z" },
                { courseId: "3", progress: 100, completedLessonsCount: 12, isCompleted: true, updatedAt: "2026-09-09T00:00:00Z" },
            ],
        })} />);

        expect(screen.getByRole("region", { name: "자동 학습 현황" })).toHaveClass("lg:col-span-2");
        expect(screen.getByLabelText("과정별 학습 진도")).toHaveClass("sm:grid-cols-2");
        expect(screen.getByText("1,250 XP")).toBeInTheDocument();
        expect(screen.getByText("최근 30일 기록된 학습 시간")).toBeInTheDocument();
        expect(screen.getByRole("progressbar", { name: "디지털 창작자 학습 진도" })).toHaveAttribute("aria-valuenow", "40");
        expect(screen.getByText("완료 단원 6개")).toBeInTheDocument();
        expect(screen.getByText("과정 완료")).toBeInTheDocument();
        expect(screen.getByText(/선생님 평가와 별도/)).toBeInTheDocument();
        expect(screen.getByText(/이해도나 숙련도 평가를 뜻하지 않습니다/)).toBeInTheDocument();
        expect(screen.getAllByText("최근 저장 9월 9일")).toHaveLength(2);
        expect(screen.getByText(/8월 11일 ~ 9월 9일/)).toBeInTheDocument();
    });

    it("연결된 계정의 기록 없음과 진도 0을 정상 데이터로 보여준다", () => {
        const { rerender } = render(<ParentLearningProgress data={createParentDashboardFixture()} />);
        expect(screen.getByText("0 XP")).toBeInTheDocument();
        expect(screen.getByText(/아직 저장된 학습 진도가 없습니다/)).toBeInTheDocument();
        expect(screen.queryByText(/학원에 계정 연결/)).not.toBeInTheDocument();

        rerender(<ParentLearningProgress data={createParentDashboardFixture({
            courses: [{ courseId: "11", progress: 0, completedLessonsCount: 0, isCompleted: false, updatedAt: "2026-09-09" }],
        })} />);
        expect(screen.getByText("학습 시작 전")).toBeInTheDocument();
        expect(screen.getByText("완료 단원 0개")).toBeInTheDocument();
        expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    });

    it("미연결과 구버전 응답을 진도 0으로 표시하지 않는다", () => {
        const { rerender } = render(<ParentLearningProgress data={createParentDashboardFixture({ learningAccountLinked: false })} />);
        expect(screen.getByText(/학원에 계정 연결을 요청/)).toBeInTheDocument();
        expect(screen.queryByText("0 XP")).not.toBeInTheDocument();
        expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

        rerender(<ParentLearningProgress data={createParentDashboardFixture({ learningAccountLinked: undefined, courses: undefined })} />);
        expect(screen.getByText(/자동 학습 현황 연결을 준비 중/)).toBeInTheDocument();
        expect(screen.queryByText("0 XP")).not.toBeInTheDocument();
    });

    it("새 과정 식별자가 와도 오류 없이 대체 이름을 표시한다", () => {
        render(<ParentLearningProgress data={createParentDashboardFixture({
            courses: [{ courseId: "fake-future-course", progress: 25, completedLessonsCount: 1, isCompleted: false, updatedAt: "2026-09-09" }],
        })} />);
        expect(screen.getByRole("heading", { name: "학습 과정 (fake-future-course)" })).toBeInTheDocument();
    });
});
