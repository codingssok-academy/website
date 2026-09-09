import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStreak } from "@/hooks/useStreak";
import { useBadges } from "@/hooks/useBadges";
import { normalizeServerStreak, syncGamificationFromSupabase, useGamificationSync } from "../gamification-sync";

type Reply = { data: Record<string, unknown> | null; error: { code: string } | null };
const fixture = vi.hoisted(() => ({
    userId: "fake-a" as string | null,
    loading: false,
    failed: false,
    rows: {} as Record<string, Record<string, unknown>>,
    pending: {} as Record<string, Promise<Reply>>,
    writes: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: fixture.userId ? { id: fixture.userId } : null, loading: fixture.loading }) }));
vi.mock("@/lib/supabase", () => ({
    createClient: () => ({
        auth: { getUser: async () => ({ data: { user: fixture.userId ? { id: fixture.userId } : null }, error: null }) },
        from: (table: string) => {
            let owner = "";
            const reply = () => ({
                data: table === "user_progress" ? fixture.rows[owner] : [{ badge_name: owner === "fake-a" ? "champion" : "seedling" }],
                error: fixture.failed ? { code: "42501" } : null,
            });
            const query = {
                select: () => query,
                eq: (_column: string, value: string) => { owner = value; return query; },
                single: () => fixture.pending[owner] || Promise.resolve(reply()),
                upsert: fixture.writes, insert: fixture.writes, update: fixture.writes,
                then: (resolve: (value: ReturnType<typeof reply>) => unknown) => Promise.resolve(reply()).then(resolve),
            };
            return query;
        },
    }),
}));

const streakA = normalizeServerStreak({ currentStreak: 12, longestStreak: 12, activeDates: ["2026-09-01"], totalDays: 12 });
function seedPreviousOwner() {
    localStorage.setItem("codingssok_gamification_user", "fake-a");
    localStorage.setItem("codingssok_streak", JSON.stringify(streakA));
    localStorage.setItem("codingssok_badges", '["champion"]');
    localStorage.setItem("codingssok_hints", "99");
}
function useDisplays() { return { streak: useStreak(), badges: useBadges() }; }

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    fixture.userId = "fake-a";
    fixture.loading = false;
    fixture.failed = false;
    fixture.pending = {};
    fixture.rows = {
        "fake-a": { streak_data: streakA, hints_count: 5, gamification_synced_at: "2026-09-09T01:00:00Z" },
        "fake-b": { streak_data: { currentStreak: 2, longestStreak: 2, activeDates: ["2026-09-08"] }, hints_count: 1, gamification_synced_at: "2026-09-09T01:00:00Z" },
    };
});
afterEach(() => cleanup());

describe("account-owned reward displays", () => {
    it("hides previous-owner caches on the very first render", () => {
        seedPreviousOwner();
        fixture.userId = "fake-b";
        const { result } = renderHook(useDisplays);
        expect(result.current.streak.streak.currentStreak).toBe(0);
        expect(result.current.streak.streak.activeDates).toEqual([]);
        expect(result.current.badges.unlockedIds).not.toContain("champion");
        expect(result.current.badges.newBadge).toBeNull();
    });

    it("masks already-mounted React state immediately on account switch and failed read", async () => {
        seedPreviousOwner();
        const { result, rerender } = renderHook(useDisplays);
        expect(result.current.streak.streak.currentStreak).toBe(12);
        expect(result.current.badges.unlockedIds).toContain("champion");
        fixture.userId = "fake-b";
        fixture.failed = true;
        rerender();
        expect(result.current.streak.streak.currentStreak).toBe(0);
        expect(result.current.badges.unlockedIds).not.toContain("champion");
        await act(async () => { await syncGamificationFromSupabase("fake-b"); });
        expect(result.current.streak.streak.currentStreak).toBe(0);
        expect(result.current.badges.unlockedIds).not.toContain("champion");
        expect(localStorage.getItem("codingssok_hints")).toBeNull();
        expect(fixture.writes).not.toHaveBeenCalled();
    });

    it("updates mounted hooks when the active account's server data arrives", async () => {
        seedPreviousOwner();
        fixture.userId = "fake-b";
        const { result } = renderHook(useDisplays);
        await act(async () => { await syncGamificationFromSupabase("fake-b"); });
        expect(result.current.streak.streak.currentStreak).toBe(2);
        expect(result.current.streak.streak.activeDates).toEqual(["2026-09-08"]);
        expect(result.current.badges.unlockedIds).toContain("seedling");
        expect(result.current.badges.unlockedIds).not.toContain("champion");
    });

    it("discards A's delayed response after B's successful sync", async () => {
        seedPreviousOwner();
        let release!: (value: Reply) => void;
        fixture.pending["fake-a"] = new Promise(resolve => { release = resolve; });
        const pending = syncGamificationFromSupabase("fake-a");
        await act(async () => {});
        fixture.userId = "fake-b";
        const { result } = renderHook(useDisplays);
        await act(async () => { await syncGamificationFromSupabase("fake-b"); });
        await act(async () => { release({ data: fixture.rows["fake-a"], error: null }); await pending; });
        expect(localStorage.getItem("codingssok_gamification_user")).toBe("fake-b");
        expect(localStorage.getItem("codingssok_hints")).toBe("1");
        expect(result.current.streak.streak.currentStreak).toBe(2);
        expect(result.current.badges.unlockedIds).not.toContain("champion");
    });

    it("clears display state and shared caches on logout", async () => {
        seedPreviousOwner();
        const { result, rerender } = renderHook(() => { useGamificationSync(fixture.userId); return useDisplays(); });
        await waitFor(() => expect(result.current.streak.streak.currentStreak).toBe(12));
        fixture.userId = null;
        rerender();
        expect(result.current.streak.streak.currentStreak).toBe(0);
        expect(result.current.badges.unlockedIds).toEqual([]);
        expect(result.current.badges.newBadge).toBeNull();
        expect(localStorage.getItem("codingssok_hints")).toBeNull();
    });

    it("does not skip a returning owner's cleared cache because of an old sync timestamp", async () => {
        seedPreviousOwner();
        localStorage.setItem("codingssok_gamification_synced_at:fake-b", "2026-09-09T01:00:00Z");
        fixture.userId = "fake-b";
        const { result } = renderHook(useDisplays);
        await act(async () => { await syncGamificationFromSupabase("fake-b"); });
        expect(result.current.streak.streak.currentStreak).toBe(2);
        expect(result.current.badges.unlockedIds).toContain("seedling");
    });
});
