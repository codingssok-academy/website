import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PARENT_STUDENT_KEY } from "@/lib/parent-client-auth";
import { FRESH_FEEDBACK_NOT_CONFIGURED_MESSAGE } from "../parent/notion-feedback-config";
import { feedbackPdfLink, isProtectedFeedbackPdfLink } from "../parent/feedback-pdf-link";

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

    it("reuses existing cards for native monthly feedback with accurate public labels", async () => {
        fetchMock.mockResolvedValue(Response.json({ found: true, source: "native-growth", totalFeedbacks: 1, feedbacks: [{
            id: "fake-native-record", date: "2026-09-01", studentName: "가짜학생", status: "완료", source: "native-growth",
            contentLearned: "가짜 홈페이지 수업", homework: "가짜 다음 목표", attitude: "", understanding: "가짜 강점", notes: "가짜 학부모 안내", files: [],
        }] }));
        render(<ParentFeedbackPage />);
        expect(await screen.findByText("2026년 9월 성장 기록")).toBeInTheDocument();
        expect(screen.getByText("다음 수업 목표")).toBeInTheDocument();
        expect(screen.getByText("잘하고 있는 점")).toBeInTheDocument();
        expect(screen.getByText("선생님 이야기")).toBeInTheDocument();
        expect(screen.queryByText("과제")).not.toBeInTheDocument();
        expect(screen.queryByText("특이사항")).not.toBeInTheDocument();
        expect(screen.getByRole("link", { name: "현황의 아이 결과물" })).toHaveAttribute("href", "/parent/dashboard");
        expect(document.querySelector("iframe")).toBeNull();
    });

    it("uses local SVG icons, preserves a one-line badge and toggles accessibly", async () => {
        fetchMock.mockResolvedValue(Response.json({ found: true, totalFeedbacks: 1, feedbacks: [{
            id: "fake-layout", date: "2026-09-08", studentName: "가짜학생", status: "완료",
            contentLearned: "길이가긴가짜학습내용".repeat(20), homework: "가짜 과제", attitude: "가짜 태도",
            understanding: "가짜 성취", notes: "가짜 안내", files: [],
        }] }));
        const { container } = render(<ParentFeedbackPage />);
        const toggle = await screen.findByRole("button", { name: /2026-09-08/ });
        expect(toggle).toHaveAttribute("aria-expanded", "true");
        expect(container.querySelector(".material-symbols-outlined")).toBeNull();
        expect(container.querySelectorAll('svg[aria-hidden="true"]').length).toBeGreaterThanOrEqual(6);
        expect(screen.getByText("완료")).toHaveStyle({ whiteSpace: "nowrap", flexShrink: "0" });
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByText("가짜 과제")).not.toBeInTheDocument();
        fireEvent.click(toggle);
        expect(screen.getByText("가짜 과제")).toBeInTheDocument();
    });

    it("uses only the protected PDF route for both the frame and new-tab link", async () => {
        const url = feedbackPdfLink("가짜학생", "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444");
        fetchMock.mockResolvedValue(Response.json({ found: true, totalFeedbacks: 1, feedbacks: [{
            id: "fake-page", date: "2026-09-07", studentName: "가짜학생", status: "완료", contentLearned: "가짜 PDF 안내",
            files: [{ name: "가짜 PDF", type: "pdf", url, previewUrl: url }],
        }] }));
        render(<ParentFeedbackPage />);
        const frame = await screen.findByTitle("가짜 PDF");
        expect(frame).toHaveAttribute("src", url);
        expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
        expect(screen.getByRole("link", { name: /새 탭/ })).toHaveAttribute("href", url);
        expect(screen.getByRole("link", { name: /새 탭/ })).toHaveStyle({ minHeight: "44px", flexShrink: "0" });
        expect(document.querySelector('iframe[src*="proxy-pdf"]')).toBeNull();
    });

    it("keeps legacy links without using the retired open proxy", async () => {
        fetchMock.mockResolvedValue(Response.json({ found: true, totalFeedbacks: 1, feedbacks: [{
            id: "fake-page", date: "2026-09-07", studentName: "가짜학생", status: "완료",
            files: [{ name: "가짜 이전 PDF", type: "pdf", url: "https://files.invalid/old.pdf" }],
        }] }));
        render(<ParentFeedbackPage />);
        expect(await screen.findByText("이 파일은 ‘새 탭’으로 열어 확인해주세요.")).toBeInTheDocument();
        expect(document.querySelector("iframe")).toBeNull();
        expect(screen.getByRole("link", { name: /새 탭/ })).toHaveAttribute("href", "https://files.invalid/old.pdf");
    });

    it.each(["https://attacker.invalid/pdf", "//attacker.invalid/pdf", "/api/proxy-pdf?url=fake", "javascript:alert(1)"])(
        "does not embed an unprotected preview URL: %s", value => {
            expect(isProtectedFeedbackPdfLink(value)).toBe(false);
        },
    );
});
