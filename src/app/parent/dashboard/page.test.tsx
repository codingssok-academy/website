import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createParentDashboardFixture } from "@/features/growth-v2/__tests__/helpers/parent-dashboard-fixture";

const mocks = vi.hoisted(() => ({
  useParentDashboard: vi.fn(),
}));

vi.mock("@/app/parent/hooks/useParentDashboard", () => ({
  useParentDashboard: mocks.useParentDashboard,
}));

import ParentDashboardPage from "./page";

describe("학부모 통합 현황판", () => {
  it("자동 기록과 선생님 성장평가를 별도 영역에 표시한다", () => {
    mocks.useParentDashboard.mockReturnValue({
      loading: false, name: "가짜학생", refresh: vi.fn(), error: null,
      data: createParentDashboardFixture({
        courses: [{ courseId: "11", progress: 40, completedLessonsCount: 6, isCompleted: false, updatedAt: "2026-09-09" }],
      }),
    });
    render(<ParentDashboardPage />);
    expect(screen.getByRole("heading", { name: "자동 학습 현황" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Growth 2.0" })).toBeInTheDocument();
    expect(screen.getByText("완료 단원 6개")).toBeInTheDocument();
    expect(screen.getByText("선생님이 완료한 성장 기록이 아직 없습니다.")).toBeInTheDocument();
  });

  it("최초 요청 오류는 학생 없음 대신 재시도 화면으로 표시한다", () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    mocks.useParentDashboard.mockReturnValue({ loading: false, name: "가짜학생", refresh, error: "가짜 오류", data: null });
    render(<ParentDashboardPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("저장된 학습 기록이 없다는 뜻은 아닙니다.");
    expect(screen.queryByText("자녀의 학습 정보를 찾지 못했습니다.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("새로고침 실패는 보존된 기록이 이전 정보임을 알린다", () => {
    mocks.useParentDashboard.mockReturnValue({ loading: false, name: "가짜학생", refresh: vi.fn(), error: "가짜 오류", data: createParentDashboardFixture() });
    render(<ParentDashboardPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("이전에 확인한 기록");
    expect(screen.getByRole("heading", { name: "가짜학생 학생의 성장 현황" })).toBeInTheDocument();
  });

  it("학습 계정 미연결 상태에서는 요약을 0회 학습으로 표시하지 않는다", () => {
    mocks.useParentDashboard.mockReturnValue({ loading: false, name: "가짜학생", refresh: vi.fn(), error: null, data: createParentDashboardFixture({ learningAccountLinked: false }) });
    render(<ParentDashboardPage />);
    expect(screen.getAllByText("미연결")).toHaveLength(3);
    expect(screen.queryByText("0분")).not.toBeInTheDocument();
    expect(screen.getByText(/학원에 계정 연결을 요청/)).toBeInTheDocument();
  });

  it("가짜 자녀의 공개된 성장·출석·메시지를 모바일 현황에 표시한다", () => {
    mocks.useParentDashboard.mockReturnValue({
      loading: false,
      name: "가짜학생",
      refresh: vi.fn(),
      data: {
        found: true,
        student: {
          id: "student-1", name: "가짜학생", school: "가짜초등학교", grade: "5학년",
          currentClass: "가짜 프로젝트반", totalXp: 100, level: 3, tier: "Iron", streak: 2,
          bestStreak: 3, accuracy: 80, totalCodeRuns: 10, totalProblems: 7, lastActive: "2026-08-25",
        },
        xp: { total: 100, today: 10, weekly: [], history: [] },
        activity: {
          todayMinutes: 25,
          totalMinutes: 80,
          recent: [
            { page_title: "가짜 반복문 학습", created_at: "2026-08-25" },
            { page_title: "login", created_at: "2026-08-24" },
          ],
        },
        feedbacks: [],
        codeHistory: [],
        announcements: [{ id: "message-1", title: "가짜 수업 안내", content: "가짜 안내 내용", isPinned: true, createdAt: "2026-08-26" }],
        growth: {
          current: {
            id: "growth-1", currentClass: "가짜 프로젝트반", strengths: "끝까지 해결했습니다.",
            currentGoal: "반복문 프로젝트 완성", classProgress: "for 반복문", parentFeedback: "꾸준히 성장하고 있습니다.",
            recordedAt: "2026-08-25",
          },
          history: [],
        },
        attendance: {
          month: "2026-08",
          summary: { scheduled: 4, present: 3, absent: 1, makeup: 0, upcoming: 0, completed: 3 },
          records: [{ id: "attendance-1", classDate: "2026-08-20", lessonTitle: "가짜 정규 수업", status: "present" }],
        },
        files: [
          {
            id: "file-1", name: "가짜 프로젝트.ent", mimeType: "application/octet-stream",
            sizeBytes: 2048, category: "result", note: "가짜 엔트리 작품", createdAt: "2026-08-25",
          },
          {
            id: "file-2", name: "가짜 작품.png", mimeType: "image/png",
            sizeBytes: 1024, category: "image", note: "가짜 이미지 작품", createdAt: "2026-08-26",
          },
        ],
        studyNotes: { count30d: 0, latestAt: null },
      },
    });

    render(<ParentDashboardPage />);

    expect(screen.getByRole("heading", { name: "가짜학생 학생의 성장 현황" })).toBeInTheDocument();
    expect(screen.getByLabelText("학부모 통합 현황판")).toHaveClass("max-w-[1100px]");
    expect(screen.getByLabelText("학습 요약")).toHaveClass("grid-cols-3");
    expect(screen.getByLabelText("학습 요약")).toHaveClass("lg:grid-cols-[minmax(260px,1.35fr)_repeat(3,minmax(140px,0.65fr))]");
    expect(screen.getByLabelText("학습 세부 현황")).toHaveClass("lg:grid-cols-2");
    expect(screen.getAllByText("가짜 프로젝트반").length).toBeGreaterThan(0);
    expect(screen.getByText("for 반복문")).toBeInTheDocument();
    expect(screen.getByText("끝까지 해결했습니다.")).toBeInTheDocument();
    expect(screen.getByText("3회")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2026년 8월 출석" })).toBeInTheDocument();
    expect(screen.getByText("가짜 수업 안내")).toBeInTheDocument();
    expect(screen.getByLabelText("선생님 메시지 목록")).not.toHaveClass("sm:grid-cols-2");
    expect(screen.getByText("가짜 반복문 학습")).toBeInTheDocument();
    expect(screen.getByText("홈페이지 로그인")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "아이 결과물" })).toBeInTheDocument();
    expect(screen.getByText("가짜 프로젝트.ent")).toBeInTheDocument();
    expect(screen.getByText("가짜 엔트리 작품")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "가짜 프로젝트.ent 다운로드" })).toHaveAttribute("href", "/api/student/files/file-1");
    expect(screen.queryByRole("button", { name: "가짜 프로젝트.ent 미리보기" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "가짜 작품.png 미리보기" }));
    expect(screen.getByRole("dialog", { name: "가짜 작품.png 미리보기" })).toBeInTheDocument();
    expect(screen.getByTitle("가짜 작품.png 미리보기 내용")).toHaveAttribute("src", "/api/student/files/file-2?mode=preview");
    expect(screen.getByRole("link", { name: "가짜 작품.png 미리보기 창에서 다운로드" })).toHaveAttribute("href", "/api/student/files/file-2");

    fireEvent.click(screen.getByRole("button", { name: "미리보기 닫기" }));
    expect(screen.queryByRole("dialog", { name: "가짜 작품.png 미리보기" })).not.toBeInTheDocument();
    expect(screen.getByText(/내부 메모는 표시되지 않습니다/)).toBeInTheDocument();
  });
});
