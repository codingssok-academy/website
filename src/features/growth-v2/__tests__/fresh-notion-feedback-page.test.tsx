import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PARENT_STUDENT_KEY } from "@/lib/parent-client-auth";
import { FRESH_FEEDBACK_NOT_CONFIGURED_MESSAGE } from "../parent/notion-feedback-config";

vi.mock("framer-motion", () => ({
    motion: {
        div: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
        span: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    },
    AnimatePresence: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));
import ParentFeedbackPage from "@/app/parent/feedback/page";

const fetchMock = vi.fn();
describe("existing parent page displays fresh feedback responses", () => {
    beforeEach(() => {
        vi.resetAllMocks(); vi.stubGlobal("fetch", fetchMock);
        localStorage.setItem(PARENT_STUDENT_KEY, "가짜학생");
    });
    afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

    it.each([
        [503, FRESH_FEEDBACK_NOT_CONFIGURED_MESSAGE],
        [503, "자녀 정보를 확인하지 못했습니다. 잠시 후 다시 시도해주세요."],
        [409, "피드백 공개 상태가 변경되었습니다. 새로고침해주세요."],
        [504, "피드백을 불러오는 데 시간이 걸리고 있습니다. 잠시 후 다시 시도해주세요."],
        [502, "수업 피드백을 불러오지 못했습니다. 잠시 후 다시 시도해주세요."],
        [502, "피드백 형식을 확인해야 합니다. 선생님께 문의해주세요."],
    ])("shows HTTP %s guidance instead of empty successful feedback", async (status, error) => {
        fetchMock.mockResolvedValue(Response.json({ error }, { status }));
        render(<ParentFeedbackPage />);
        expect(await screen.findByText(error)).toBeInTheDocument();
        expect(screen.queryByText("작성 완료된 피드백이 아직 없습니다.")).not.toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledWith("/api/parent/lookup?name=" + encodeURIComponent("가짜학생"));
    });

    it("shows a verified empty history as its own state", async () => {
        fetchMock.mockResolvedValue(Response.json({ found: false, totalFeedbacks: 0, feedbacks: [], message: "아직 공개된 수업 피드백이 없습니다." }));
        render(<ParentFeedbackPage />);
        expect(await screen.findByText("아직 공개된 수업 피드백이 없습니다.")).toBeInTheDocument();
    });

    it("renders the public-only feedback payload without raw Notion data", async () => {
        fetchMock.mockResolvedValue(Response.json({ found: true, totalFeedbacks: 1, feedbacks: [{
            id: "fake-public-page", date: "2026-09-07", studentName: "가짜학생", status: "완료",
            contentLearned: "가짜 반복문 학습", homework: "", attitude: "", understanding: "", notes: "가짜 공개 안내", files: [],
        }] }));
        render(<ParentFeedbackPage />);
        expect((await screen.findAllByText("가짜 반복문 학습")).length).toBeGreaterThan(0);
        expect(screen.getByText("가짜 공개 안내")).toBeInTheDocument();
        expect(screen.queryByText("서비스 일시 중단")).not.toBeInTheDocument();
    });
});
