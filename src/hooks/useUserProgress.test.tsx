import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUserProgress } from "./useUserProgress";

type Reply = { data: Record<string, unknown> | null; error: { message: string } | null };
type AuthListener = (event: string, session: { user: { id: string } } | null) => void;

const fixture = vi.hoisted(() => ({
    configured: true,
    preview: false,
    userId: "fake-student-a" as string | null,
    rows: {} as Record<string, Record<string, unknown> | null>,
    failure: false,
    pending: null as Promise<Reply> | null,
    authListener: null as AuthListener | null,
    writes: vi.fn(),
    unsubscribe: vi.fn(),
    from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
    isSupabaseConfigured: () => fixture.configured,
    isLocalPreviewAuthEnabled: () => fixture.preview,
    createClient: () => ({
        auth: {
            getUser: async () => ({ data: { user: fixture.userId ? { id: fixture.userId } : null }, error: null }),
            onAuthStateChange: (listener: AuthListener) => {
                fixture.authListener = listener;
                return { data: { subscription: { unsubscribe: fixture.unsubscribe } } };
            },
        },
        from: fixture.from,
    }),
}));

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    fixture.configured = true;
    fixture.preview = false;
    fixture.userId = "fake-student-a";
    fixture.rows = {
        "fake-student-a": { xp: 120, level: 2, streak: 1, tier: "Iron" },
        "fake-student-b": { xp: 30, level: 1, streak: 0, tier: "Iron" },
    };
    fixture.failure = false;
    fixture.pending = null;
    fixture.authListener = null;
    fixture.from.mockImplementation((table: string) => {
        let owner = fixture.userId || "";
        const reply = () => table === "user_progress"
            ? { data: fixture.failure ? null : fixture.rows[owner] ?? null, error: fixture.failure ? { message: "offline" } : null }
            : { data: table === "user_course_progress" ? [] : null, error: table === "user_course_progress" ? null : { message: "optional table missing" } };
        const query = {
            select: () => query,
            eq: (column: string, value: string) => { if (column === "user_id") owner = value; return query; },
            maybeSingle: () => {
                const pending = fixture.pending;
                fixture.pending = null;
                return pending || Promise.resolve(reply());
            },
            upsert: (...args: unknown[]) => { fixture.writes(table, "upsert", ...args); return query; },
            update: (...args: unknown[]) => { fixture.writes(table, "update", ...args); return query; },
            insert: (...args: unknown[]) => { fixture.writes(table, "insert", ...args); return query; },
            then: (resolve: (value: ReturnType<typeof reply>) => unknown) => Promise.resolve(reply()).then(resolve),
        };
        return query;
    });
});

afterEach(() => cleanup());

describe("server-owned student progress", () => {
    it("reads real server totals without importing the old shared or guest cache", async () => {
        localStorage.setItem("codingssok_progress", JSON.stringify({ xp: 99999 }));
        localStorage.setItem("codingssok_progress:guest", JSON.stringify({ xp: 88888 }));
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.hasLoaded).toBe(true));
        expect(result.current.progress.xp).toBe(120);
        expect(result.current.loading).toBe(false);
        expect(result.current.error).toBeNull();
        expect(JSON.parse(localStorage.getItem("codingssok_progress:fake-student-a") || "{}").xp).toBe(120);
        expect(fixture.writes).not.toHaveBeenCalled();
    });

    it("never optimistically adds arbitrary XP or writes user_progress online", async () => {
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.hasLoaded).toBe(true));
        act(() => {
            result.current.addXP(10000);
            result.current.update({ xp: 20000, tier: "Diamond", streak: 500 });
            result.current.updateStreak();
        });
        expect(result.current.progress.xp).toBe(120);
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.progress).toMatchObject({ xp: 120, tier: "Iron", streak: 1 });
        expect(fixture.writes).not.toHaveBeenCalled();
    });

    it("refreshes from the server after an award event and window focus", async () => {
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.progress.xp).toBe(120));
        fixture.rows["fake-student-a"] = { xp: 155, level: 2 };
        act(() => window.dispatchEvent(new CustomEvent("xp-earned", { detail: { amount: 9999 } })));
        await waitFor(() => expect(result.current.progress.xp).toBe(155));
        fixture.rows["fake-student-a"] = { xp: 170, level: 2 };
        act(() => window.dispatchEvent(new Event("focus")));
        await waitFor(() => expect(result.current.progress.xp).toBe(170));
    });

    it("reports a failed initial load instead of claiming successful zero progress", async () => {
        fixture.failure = true;
        localStorage.setItem("codingssok_progress:fake-student-a", JSON.stringify({ xp: 95 }));
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.hasLoaded).toBe(false);
        expect(result.current.loading).toBe(false);
        expect(result.current.progress.xp).toBe(95);
        expect(fixture.writes).not.toHaveBeenCalled();
    });

    it("retains the same student's last confirmed XP if a refresh fails", async () => {
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.hasLoaded).toBe(true));
        fixture.failure = true;
        await act(async () => { await result.current.refresh(); });
        expect(result.current.error).not.toBeNull();
        expect(result.current.hasLoaded).toBe(true);
        expect(result.current.progress.xp).toBe(120);
    });

    it("treats a missing user_progress row as unavailable, not a newly created zero row", async () => {
        fixture.rows["fake-student-a"] = null;
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.hasLoaded).toBe(false);
        expect(fixture.writes).not.toHaveBeenCalled();
    });

    it("isolates account caches and discards a delayed read after account switch", async () => {
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.progress.xp).toBe(120));
        let release!: (reply: Reply) => void;
        fixture.pending = new Promise<Reply>(resolve => { release = resolve; });
        act(() => window.dispatchEvent(new Event("focus")));
        await waitFor(() => expect(fixture.pending).toBeNull());
        fixture.userId = "fake-student-b";
        act(() => fixture.authListener?.("SIGNED_IN", { user: { id: "fake-student-b" } }));
        expect(result.current.hasLoaded).toBe(false);
        expect(result.current.progress.xp).not.toBe(120);
        await waitFor(() => expect(result.current.progress.xp).toBe(30));
        await act(async () => release({ data: { xp: 9000, level: 30 }, error: null }));
        expect(result.current.progress.xp).toBe(30);
        expect(JSON.parse(localStorage.getItem("codingssok_progress:fake-student-a") || "{}").xp).toBe(120);
        expect(JSON.parse(localStorage.getItem("codingssok_progress:fake-student-b") || "{}").xp).toBe(30);
        fixture.userId = null;
        act(() => fixture.authListener?.("SIGNED_OUT", null));
        expect(result.current.hasLoaded).toBe(false);
        expect(result.current.isSupabase).toBe(false);
        expect(result.current.progress.xp).toBe(0);
    });

    it("keeps local preview XP in a separate guest cache", async () => {
        fixture.configured = false;
        fixture.preview = true;
        localStorage.setItem("codingssok_progress", JSON.stringify({ xp: 99999 }));
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.hasLoaded).toBe(true));
        expect(result.current.progress.xp).toBe(0);
        act(() => result.current.addXP(15));
        expect(result.current.progress.xp).toBe(15);
        expect(JSON.parse(localStorage.getItem("codingssok_progress:guest") || "{}").xp).toBe(15);
        expect(fixture.from).not.toHaveBeenCalled();
    });

    it("does not turn a missing live configuration into local fake progress", async () => {
        fixture.configured = false;
        fixture.preview = false;
        const { result } = renderHook(() => useUserProgress());
        await waitFor(() => expect(result.current.error).not.toBeNull());
        act(() => result.current.addXP(1000));
        expect(result.current.hasLoaded).toBe(false);
        expect(result.current.progress.xp).toBe(0);
        expect(localStorage.getItem("codingssok_progress:guest")).toBeNull();
    });
});
