import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import StreakWidget from "@/components/ui/StreakWidget";
import { syncGamificationFromSupabase, syncGamificationToSupabase } from "../gamification-sync";

const fixture = vi.hoisted(() => ({
    userId: "fake-student-a",
    progress: {} as Record<string, unknown>,
    writes: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
    createClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: fixture.userId } }, error: null }) },
        from: (table: string) => {
            const reply = () => ({ data: table === "user_progress" ? fixture.progress : [], error: null });
            const query = {
                select: () => query,
                eq: () => query,
                single: async () => reply(),
                upsert: fixture.writes,
                insert: fixture.writes,
                update: fixture.writes,
                then: (resolve: (value: ReturnType<typeof reply>) => unknown) => Promise.resolve(reply()).then(resolve),
            };
            return query;
        },
    }),
}));

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    fixture.userId = "fake-student-a";
    fixture.progress = {
        streak_data: {}, hints_count: 0, xp_boost_data: {}, profile_effects: [],
        total_code_runs: 0, gamification_synced_at: null,
    };
});

describe("read-only gamification sync", () => {
    it("normalizes a fresh empty streak so the learning widget can mount", async () => {
        await syncGamificationFromSupabase("fake-student-a");
        expect(JSON.parse(localStorage.getItem("codingssok_streak")!)).toEqual({
            currentStreak: 0, longestStreak: 0, lastActiveDate: "", activeDates: [],
            frozenDates: [], iceItems: 0, totalDays: 0,
        });
        render(createElement(StreakWidget));
        expect(screen.getByText("0일 연속")).toBeInTheDocument();
    });

    it("normalizes partial or malformed server streak fields without granting rewards", async () => {
        fixture.progress.streak_data = {
            currentStreak: -3, longestStreak: 2, activeDates: ["2026-09-09", "2026-09-09", null],
            frozenDates: {}, iceItems: "99", totalDays: 1,
        };
        await syncGamificationFromSupabase("fake-student-a");
        expect(JSON.parse(localStorage.getItem("codingssok_streak")!)).toEqual({
            currentStreak: 0, longestStreak: 2, lastActiveDate: "", activeDates: ["2026-09-09"],
            frozenDates: [], iceItems: 0, totalDays: 1,
        });
    });

    it("never pushes browser counters or badges into the protected database", async () => {
        localStorage.setItem("codingssok_code_runs", "99999");
        localStorage.setItem("codingssok_badges", '["fake-extra-badge"]');
        await syncGamificationToSupabase("fake-student-a");
        expect(fixture.writes).not.toHaveBeenCalled();
        expect(localStorage.getItem("codingssok_code_runs")).toBe("0");
        expect(localStorage.getItem("codingssok_badges")).toBe("[]");
    });

    it("clears the previous account's rewards even when the new server row has never synced", async () => {
        localStorage.setItem("codingssok_gamification_user", "fake-student-b");
        localStorage.setItem("codingssok_hints", "50");
        localStorage.setItem("codingssok_xp_boost", '{"multiplier":99}');
        localStorage.setItem("codingssok_profile_effects", '["fake-effect"]');
        await syncGamificationFromSupabase("fake-student-a");
        expect(localStorage.getItem("codingssok_gamification_user")).toBe("fake-student-a");
        expect(localStorage.getItem("codingssok_hints")).toBe("0");
        expect(localStorage.getItem("codingssok_xp_boost")).toBe("{}");
        expect(localStorage.getItem("codingssok_profile_effects")).toBe("[]");
    });

    it("does not apply a previous account's pending response to the active user", async () => {
        fixture.userId = "fake-student-b";
        localStorage.setItem("codingssok_gamification_user", "fake-student-b");
        localStorage.setItem("codingssok_hints", "7");
        await syncGamificationFromSupabase("fake-student-a");
        expect(localStorage.getItem("codingssok_hints")).toBe("7");
        expect(localStorage.getItem("codingssok_gamification_user")).toBe("fake-student-b");
        expect(fixture.writes).not.toHaveBeenCalled();
    });
});
