import type { DashboardData } from "@/app/parent/hooks/useParentDashboard";

export function createParentDashboardFixture(patch: Partial<DashboardData> = {}): DashboardData {
    return {
        found: true,
        student: {
            id: "fake-student-id", name: "가짜학생", school: null, grade: null, currentClass: null,
            totalXp: 0, level: 1, tier: "Iron", streak: 0, bestStreak: 0, accuracy: 0,
            totalCodeRuns: 0, totalProblems: 0, lastActive: null,
        },
        xp: { total: 0, today: 0, weekly: [] },
        activity: {
            todayMinutes: 0, totalMinutes: 0, recent: [], scope: "last_30_days",
            periodStart: "2026-08-11", periodEnd: "2026-09-09", timeZone: "Asia/Seoul",
        },
        feedbacks: [], codeHistory: [], announcements: [],
        growth: { current: null, history: [] }, attendance: null, files: [],
        studyNotes: { count30d: 0, latestAt: null },
        learningAccountLinked: true, courses: [],
        ...patch,
    };
}
