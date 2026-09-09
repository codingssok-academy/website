import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    loginPoints: vi.fn(), sync: vi.fn(), providerDepths: [] as number[],
    progressReady: true, pathname: "/dashboard/learning", refresh: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/contexts/AuthContext", async () => {
    const React = await import("react");
    const user = { id: "fake-provider-student", name: "가짜인증학생", role: "student" };
    const Context = React.createContext({ user: null as typeof user | null, depth: 0, loading: false, signOut: vi.fn() });
    return {
        useAuth: () => React.useContext(Context),
        AuthProvider: ({ children }: { children: React.ReactNode }) => {
            const parent = React.useContext(Context);
            mocks.providerDepths.push(parent.depth + 1);
            return <Context.Provider value={{ ...parent, user, depth: parent.depth + 1 }}>{children}</Context.Provider>;
        },
    };
});
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/useUserProgress", () => ({ useUserProgress: () => ({
    progress: { xp: 120, level: 2, tier: "Iron", badges: [], goals: [] }, addXP: vi.fn(),
    loading: false, error: mocks.progressReady ? null : "가짜 오류", hasLoaded: mocks.progressReady, refresh: mocks.refresh,
}) }));
vi.mock("@/features/growth-v2/student/useLoginLearningPoints", () => ({ useLoginLearningPoints: (id: string) => {
    mocks.loginPoints(id);
    return { loading: false, error: null, checked: true, retry: vi.fn() };
} }));
vi.mock("@/lib/gamification-sync", () => ({ useGamificationSync: (id: string) => mocks.sync(id) }));
vi.mock("@/hooks/useStudyTimer", () => ({ useStudyTimer: () => ({}) }));
vi.mock("@/hooks/useProfileEffect", () => ({ useProfileEffect: () => null }));
vi.mock("@/lib/supabase", () => ({ createClient: () => {
    const query = { select: () => query, eq: () => query, limit: () => query, maybeSingle: async () => ({ data: null }) };
    return { from: () => query };
} }));
vi.mock("@/data/courses", () => ({ COURSES: [] }));
vi.mock("@/components/ui/StreakWidget", () => ({ default: () => null }));
vi.mock("@/components/ui/DailyMissions", () => ({ default: () => null }));
vi.mock("@/components/ui/Leaderboard", () => ({ default: () => null }));
vi.mock("@/components/ui/FriendChallenges", () => ({ default: () => null }));
vi.mock("@/components/ui/BadgeNotification", () => ({ default: () => null }));
vi.mock("@/components/ui/PromotionNotification", () => ({ default: () => null }));
vi.mock("@/components/ui/XPToast", () => ({ XPToast: () => null }));
vi.mock("@/lib/reward-engine", () => ({ recordMissionClaim: vi.fn() }));
vi.mock("@/app/dashboard/learning/StudentSwRegister", () => ({ default: () => null }));
vi.mock("@/app/dashboard/learning/MobileAppLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/app/dashboard/learning/components/GamificationBar", () => ({ GamificationBar: () => <div>확인된 XP 요약</div> }));
vi.mock("@/components/motion/page-transition", () => ({ PageTransition: ({ children }: { children: React.ReactNode }) => children }));

import LearningLayout from "@/app/dashboard/learning/layout";

beforeEach(() => {
    mocks.loginPoints.mockClear(); mocks.sync.mockClear(); mocks.providerDepths.length = 0;
    mocks.progressReady = true; mocks.pathname = "/dashboard/learning";
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => vi.unstubAllGlobals());

describe("학습 레이아웃 인증학생 연동", () => {
    it("단일 Provider 안에서 로그인포인트와 동기화 훅이 인증학생을 받는다", async () => {
        render(<StrictMode><LearningLayout><p>가짜 학습 내용</p></LearningLayout></StrictMode>);
        await waitFor(() => expect(mocks.loginPoints).toHaveBeenCalledWith("fake-provider-student"));
        expect(mocks.sync).toHaveBeenCalledWith("fake-provider-student");
        expect(mocks.providerDepths.every(depth => depth === 1)).toBe(true);
        expect(mocks.loginPoints.mock.calls.every(([id]) => id === "fake-provider-student")).toBe(true);
        expect(mocks.loginPoints.mock.calls.length).toBeLessThan(12);
        expect(screen.getByText("가짜 학습 내용")).toBeInTheDocument();
        expect(screen.getByText(/실제 수업의 월별 출석과는 별개/)).toBeInTheDocument();
    });

    it("일반 학습화면의 XP 최초실패에는 미확정 숫자를 가리고 재시도를 보여준다", async () => {
        mocks.progressReady = false; mocks.pathname = "/dashboard/learning/problems";
        render(<LearningLayout><p>가짜 문제 내용</p></LearningLayout>);
        expect(await screen.findByRole("alert")).toHaveTextContent("기록이 0이라는 뜻은 아닙니다.");
        expect(screen.getByRole("button", { name: "학습 XP 다시 시도" })).toBeInTheDocument();
        expect(screen.queryByText("확인된 XP 요약")).not.toBeInTheDocument();
        expect(screen.queryByText("120")).not.toBeInTheDocument();
    });
});
