import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LearningDashboard from "@/app/dashboard/learning/page";

const mocks = vi.hoisted(() => {
    const eq = vi.fn();
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    return {
        eq, select, from, client: { from }, push: vi.fn(),
        user: { id: "fake-responsive-student", name: "가짜화면학생", role: "student" },
        progressState: { loading: false, error: null as string | null, hasLoaded: true, refresh: vi.fn().mockResolvedValue(undefined) },
    };
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => mocks.client }));
vi.mock("@/contexts/AuthContext", () => ({
    useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/hooks/useUserProgress", () => ({
    useUserProgress: () => ({ progress: { tier: "Iron", level: 1, xp: 0 }, ...mocks.progressState }),
}));
vi.mock("@/components/ui/HomeworkBanner", () => ({ default: () => null }));
vi.mock("@/app/dashboard/learning/components/LearningResumeCard", () => ({ default: () => null }));
vi.mock("@/data/courses", () => {
    const courses = [{
        id: "fake-responsive-course", title: "가짜 시험 코스", description: "화면 전환 검사 전용",
        gradient: "linear-gradient(#2563eb, #3b82f6)", totalUnits: 4,
    }];
    return { COURSES: courses, STUDENT_SHELF_COURSES: courses };
});

const mobileHeading = "오늘 수업 자료와 결과물을 한 곳에서 관리합니다.";

// Render the real page and real mobile screen; replace only data/services and
// unrelated widgets. The mobile branch itself is deliberately not mocked.
describe("Growth 2.0 learning dashboard responsive Hook order", () => {
    const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth")!;
    const originalStandalone = Object.getOwnPropertyDescriptor(navigator, "standalone");
    let standaloneMedia: boolean;
    let network: ReturnType<typeof vi.fn>;

    function setWidth(width: number) {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    }

    async function resize(width: number) {
        await act(async () => {
            setWidth(width);
            fireEvent(window, new Event("resize"));
        });
    }

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.user.id = "fake-responsive-student";
        mocks.progressState.loading = false;
        mocks.progressState.error = null;
        mocks.progressState.hasLoaded = true;
        standaloneMedia = false;
        setWidth(1280);
        Object.defineProperty(navigator, "standalone", { configurable: true, value: false });
        vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
            matches: query === "(display-mode: standalone)" && standaloneMedia,
            media: query, onchange: null,
            addListener: vi.fn(), removeListener: vi.fn(),
            addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
        })));
        vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
            callback(0);
            return 1;
        });
        network = vi.fn(() => { throw new Error("Network access is forbidden in the responsive regression test"); });
        vi.stubGlobal("fetch", network);
        mocks.eq.mockResolvedValue({ data: [], error: null });
    });

    afterEach(() => {
        cleanup();
        expect(network).not.toHaveBeenCalled();
        Object.defineProperty(window, "innerWidth", originalWidth);
        if (originalStandalone) Object.defineProperty(navigator, "standalone", originalStandalone);
        else delete (navigator as Navigator & { standalone?: boolean }).standalone;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it.each([320, 390, 518, 767])("opens the actual mobile screen at %ipx without a Hook-order crash", async width => {
        setWidth(width);
        render(<LearningDashboard />);
        expect(await screen.findByRole("heading", { name: mobileHeading })).toBeInTheDocument();
        expect(screen.getByText("가짜화면학생")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /성장 기록/ })).toHaveAttribute("href", "/dashboard/learning/growth");
        expect(screen.queryByRole("button", { name: /성장기록/ })).not.toBeInTheDocument();
    });

    it.each([768, 1280])("keeps the desktop screen at %ipx", async width => {
        setWidth(width);
        render(<LearningDashboard />);
        expect(await screen.findByRole("button", { name: /성장기록/ })).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: mobileHeading })).not.toBeInTheDocument();
        expect(mocks.from).toHaveBeenCalledWith("user_course_progress");
        expect(mocks.eq).toHaveBeenCalledWith("user_id", "fake-responsive-student");
    });

    it("switches repeatedly between desktop and mobile without changing Hook order", async () => {
        render(<LearningDashboard />);
        await screen.findByRole("button", { name: /성장기록/ });
        for (let cycle = 0; cycle < 3; cycle++) {
            await resize(518);
            expect(screen.getByRole("heading", { name: mobileHeading })).toBeInTheDocument();
            await resize(1280);
            expect(screen.getByRole("button", { name: /성장기록/ })).toBeInTheDocument();
            expect(screen.getByText("가짜화면학생")).toBeInTheDocument();
        }
    });

    it("shows mobile while progress is pending and can return to desktop after it resolves", async () => {
        let resolveProgress!: (value: { data: unknown[]; error: null }) => void;
        mocks.eq.mockReturnValue(new Promise(resolve => { resolveProgress = resolve; }));
        setWidth(390);
        render(<LearningDashboard />);
        expect(await screen.findByRole("heading", { name: mobileHeading })).toBeInTheDocument();
        await act(async () => {
            resolveProgress({
                data: [{ course_id: "fake-responsive-course", completed_lessons: ["fake-page"], is_completed: false }],
                error: null,
            });
        });
        await resize(1280);
        expect(screen.getByRole("button", { name: /성장기록/ })).toBeInTheDocument();
        expect(document.querySelector<HTMLElement>(".bk-cover-progress-fill")?.style.width).toBe("25%");
    });

    it("supports standalone display mode on a wide screen", async () => {
        standaloneMedia = true;
        render(<LearningDashboard />);
        expect(await screen.findByRole("heading", { name: mobileHeading })).toBeInTheDocument();
    });

    it("supports the iOS standalone flag on a wide screen", async () => {
        Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
        render(<LearningDashboard />);
        expect(await screen.findByRole("heading", { name: mobileHeading })).toBeInTheDocument();
    });

    it("also keeps mobile rendering stable under React StrictMode", async () => {
        setWidth(518);
        render(<StrictMode><LearningDashboard /></StrictMode>);
        expect(await screen.findByRole("heading", { name: mobileHeading })).toBeInTheDocument();
        await resize(1280);
        expect(await screen.findByRole("button", { name: /성장기록/ })).toBeInTheDocument();
    });

    it("shows course-query failure and repeated retry failure without a confirmed zero", async () => {
        mocks.eq.mockResolvedValue({ data: null, error: { message: "가짜 코스 오류" } });
        render(<LearningDashboard />);
        expect(await screen.findByRole("alert")).toHaveTextContent("코스 진도 정보를 불러오지 못했습니다.");
        expect(screen.getByRole("alert")).toHaveTextContent("기록이 0이라는 뜻은 아닙니다.");
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "코스 진도 다시 시도" })); });
        expect(screen.getByRole("button", { name: "코스 진도 다시 시도" })).toBeEnabled();
        expect(document.querySelector(".bk-cover-progress-fill")).toBeNull();
        mocks.eq.mockResolvedValueOnce({ data: [], error: null });
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "코스 진도 다시 시도" })); });
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("keeps XP failure visible when retry fails and calls the progress refresh", async () => {
        mocks.progressState.error = "가짜 XP 오류";
        mocks.progressState.hasLoaded = false;
        render(<LearningDashboard />);
        expect(await screen.findByRole("alert")).toHaveTextContent("학습 XP 정보를 불러오지 못했습니다.");
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "학습 XP 다시 시도" })); });
        expect(mocks.progressState.refresh).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("alert")).toHaveTextContent("기록이 0이라는 뜻은 아닙니다.");
    });

    it("removes the previous student's course bars while the new account loads", async () => {
        mocks.eq.mockResolvedValueOnce({ data: [{ course_id: "fake-responsive-course", progress: 75 }], error: null });
        const { rerender } = render(<LearningDashboard />);
        await act(async () => {});
        expect(document.querySelector<HTMLElement>(".bk-cover-progress-fill")?.style.width).toBe("75%");
        mocks.eq.mockReturnValueOnce(new Promise(() => {}));
        mocks.user.id = "fake-other-student";
        rerender(<LearningDashboard />);
        expect(document.querySelector(".bk-cover-progress-fill")).toBeNull();
        expect(screen.getByRole("status")).toHaveTextContent("코스 진도 정보를 확인하고 있습니다.");
    });
});
