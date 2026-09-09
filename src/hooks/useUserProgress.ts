"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { createClient, isLocalPreviewAuthEnabled, isSupabaseConfigured } from "@/lib/supabase";
import { calcLevel } from "@/lib/xp-engine";

/* ── Types ── */
export interface UserProgress {
    xp: number;
    level: number;
    streak: number;
    best_streak: number;
    lastActiveDate: string;
    completedCourses: string[];
    completedChallenges: string[];
    badges: string[];
    totalProblems: number;
    accuracy: number;
    avgSolveTime: number;
    rank: number;
    tier: string;
    placement_done: boolean;
    points: number;
    goals: GoalProgress[];
}

export interface GoalProgress {
    id: string;
    name: string;
    progress: number; // 0-100
    target: number;
    current: number;
}

const PROGRESS_KEY = "codingssok_progress";

const DEFAULT_PROGRESS: UserProgress = {
    xp: 0,
    level: 1,
    streak: 0,
    best_streak: 0,
    lastActiveDate: new Date().toISOString().split("T")[0],
    completedCourses: [],
    completedChallenges: [],
    badges: [],
    totalProblems: 0,
    accuracy: 0,
    avgSolveTime: 0,
    rank: 999,
    tier: "Bronze",
    placement_done: false,
    points: 0,
    goals: [],
};

function loadProgressLocal(owner: string): UserProgress {
    if (typeof window === "undefined") return DEFAULT_PROGRESS;
    try {
        // Never import the old, shared cache into a different student's session.
        const raw = localStorage.getItem(`${PROGRESS_KEY}:${owner}`);
        return raw ? { ...DEFAULT_PROGRESS, ...JSON.parse(raw) } : DEFAULT_PROGRESS;
    } catch { return DEFAULT_PROGRESS; }
}

function saveProgressLocal(p: UserProgress, owner: string) {
    if (typeof window === "undefined") return;
    try { localStorage.setItem(`${PROGRESS_KEY}:${owner}`, JSON.stringify(p)); } catch { /* cache is optional */ }
}

function canUseGuestProgress() {
    return !isSupabaseConfigured() && isLocalPreviewAuthEnabled();
}

/* ── Hook ── */
export function useUserProgress() {
    const [progress, setProgress] = useState<UserProgress>(DEFAULT_PROGRESS);
    const [userId, setUserId] = useState<string | null>(null);
    const [isSupabase, setIsSupabase] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [hasLoaded, setHasLoaded] = useState(false);
    const activeUserId = useRef<string | null>(null);
    const requestVersion = useRef(0);
    const mounted = useRef(false);

    // Online totals are read-only: only the server award API can change XP.
    const refresh = useCallback(async () => {
        if (!mounted.current) return;
        const version = ++requestVersion.current;
        const isCurrent = () => mounted.current && version === requestVersion.current;
        setLoading(true);
        setError(null);
        try {
            if (canUseGuestProgress()) {
                activeUserId.current = null;
                setUserId(null);
                setIsSupabase(false);
                setProgress(loadProgressLocal("guest"));
                setHasLoaded(true);
                return;
            }
            if (!isSupabaseConfigured()) throw new Error("Progress server is unavailable");

            const sb = createClient();
            const { data: { user }, error: authError } = await sb.auth.getUser();
            if (!isCurrent()) return;
            if (authError) throw authError;
            if (!user) {
                activeUserId.current = null;
                setUserId(null);
                setIsSupabase(false);
                setProgress(DEFAULT_PROGRESS);
                setHasLoaded(false);
                setError("로그인 후 학습 점수를 확인할 수 있습니다.");
                return;
            }

            if (activeUserId.current !== user.id) {
                activeUserId.current = user.id;
                setProgress(loadProgressLocal(user.id));
                setHasLoaded(false);
            }
            setUserId(user.id);
            setIsSupabase(true);

            const { data: up, error: progressError } = await sb
                .from("user_progress")
                .select("*")
                .eq("user_id", user.id)
                .maybeSingle();
            if (!isCurrent()) return;
            // A failed/missing row is not a successful zero-XP result.
            if (progressError || !up) throw progressError || new Error("Progress row is unavailable");

            // Legacy extras are optional; they must not erase valid core XP.
            const [badgesResult, coursesResult, challengesResult, goalsResult] = await Promise.all([
                sb.from("user_badges").select("badge_name").eq("user_id", user.id),
                sb.from("user_course_progress").select("course_id").eq("user_id", user.id).eq("is_completed", true),
                sb.from("user_challenges").select("challenge_id").eq("user_id", user.id).eq("status", "completed"),
                sb.from("user_goals").select("id, title, target, current").eq("user_id", user.id).eq("is_completed", false),
            ]);
            const badges = badgesResult.data;
            const courses = coursesResult.data;
            const challenges = challengesResult.data;
            const goals = goalsResult.data;

            if (isCurrent()) {
                const p: UserProgress = {
                    xp: up.xp ?? 0,
                    level: up.level ?? 1,
                    streak: up.streak ?? 0,
                    best_streak: up.best_streak ?? 0,
                    lastActiveDate: up.last_active_date ?? new Date().toISOString().split("T")[0],
                    totalProblems: up.total_problems ?? 0,
                    accuracy: up.accuracy ?? 0,
                    avgSolveTime: up.avg_solve_time_minutes ?? 0,
                    rank: up.rank ?? 999,
                    tier: up.tier ?? "Bronze",
                    placement_done: up.placement_done ?? false,
                    points: up.xp ?? 0,
                    completedCourses: (courses as { course_id: string }[] | null)?.map(c => c.course_id) ?? [],
                    completedChallenges: (challenges as { challenge_id: string }[] | null)?.map(c => c.challenge_id) ?? [],
                    badges: (badges as { badge_name: string }[] | null)?.map(b => b.badge_name) ?? [],
                    goals: (goals as { id: string; title: string; target: number; current: number }[] | null)?.map(g => ({
                        id: g.id,
                        name: g.title,
                        progress: g.target > 0 ? Math.round((g.current / g.target) * 100) : 0,
                        target: g.target,
                        current: g.current,
                    })) ?? [],
                };
                setProgress(p);
                saveProgressLocal(p, user.id);
                setHasLoaded(true);
            }
        } catch {
            if (isCurrent()) setError("학습 점수를 불러오지 못했습니다. 다시 시도해주세요.");
        } finally {
            if (isCurrent()) setLoading(false);
        }
    }, []);

    useEffect(() => {
        mounted.current = true;
        const onRefresh = () => { void refresh(); };
        const initialTimer = setTimeout(onRefresh, 0);
        window.addEventListener("xp-earned", onRefresh);
        window.addEventListener("focus", onRefresh);
        let unsubscribe: (() => void) | undefined;
        let authTimer: ReturnType<typeof setTimeout> | undefined;
        if (isSupabaseConfigured()) {
            const sb = createClient();
            const { data } = sb.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
                const nextId = session?.user.id ?? null;
                if (event !== "SIGNED_OUT" && nextId === activeUserId.current) return;
                // Invalidate pending reads before showing another student's session.
                requestVersion.current += 1;
                activeUserId.current = nextId;
                setUserId(nextId);
                setIsSupabase(Boolean(nextId));
                setProgress(nextId ? loadProgressLocal(nextId) : DEFAULT_PROGRESS);
                setHasLoaded(false);
                setError(null);
                setLoading(Boolean(nextId));
                clearTimeout(authTimer);
                if (nextId) {
                    // Do not invoke Supabase APIs inside its auth callback.
                    authTimer = setTimeout(onRefresh, 0);
                }
            });
            unsubscribe = () => data.subscription.unsubscribe();
        }
        return () => {
            mounted.current = false;
            requestVersion.current += 1;
            clearTimeout(initialTimer);
            clearTimeout(authTimer);
            unsubscribe?.();
            window.removeEventListener("xp-earned", onRefresh);
            window.removeEventListener("focus", onRefresh);
        };
    }, [refresh]);

    const saveGuest = useCallback((patch: (previous: UserProgress) => UserProgress) => {
        setProgress(previous => {
            const next = patch(previous);
            saveProgressLocal(next, "guest");
            return next;
        });
    }, []);

    const update = useCallback((patch: Partial<UserProgress>) => {
        if (!canUseGuestProgress()) {
            void refresh();
            return;
        }
        saveGuest(previous => ({ ...previous, ...patch }));
    }, [refresh, saveGuest]);

    const addXP = useCallback((amount: number) => {
        if (!canUseGuestProgress()) {
            void refresh();
            return;
        }
        const boostMultiplier = (typeof document !== "undefined" &&
            document.documentElement.getAttribute("data-xp-boost") === "2") ? 2 : 1;
        saveGuest(previous => {
            const xp = previous.xp + amount * boostMultiplier;
            return { ...previous, xp, level: calcLevel(xp) };
        });
    }, [refresh, saveGuest]);

    const completeChallenge = useCallback(async (id: string) => {
        if (canUseGuestProgress()) {
            saveGuest(previous => previous.completedChallenges.includes(id) ? previous : {
                ...previous,
                completedChallenges: [...previous.completedChallenges, id],
                totalProblems: previous.totalProblems + 1,
            });
            return;
        }
        if (isSupabase && userId) {
            try {
                const sb = createClient();
                const { error: writeError } = await sb.from("user_challenges").upsert(
                    { user_id: userId, challenge_id: id, status: "completed", completed_at: new Date().toISOString() },
                    { onConflict: "user_id,challenge_id" },
                );
                if (writeError) throw writeError;
                await refresh();
            } catch {
                if (mounted.current && activeUserId.current === userId) setError("완료 기록을 저장하지 못했습니다.");
            }
        }
    }, [isSupabase, userId, refresh, saveGuest]);

    const completeCourse = useCallback(async (id: string) => {
        if (canUseGuestProgress()) saveGuest(prev => {
            if (prev.completedCourses.includes(id)) return prev;
            const next = { ...prev, completedCourses: [...prev.completedCourses, id] };
            return next;
        });
        if (isSupabase && userId) {
            try {
                const sb = createClient();
                const { error: writeError } = await sb.from("user_course_progress").upsert(
                    { user_id: userId, course_id: id, is_completed: true },
                    { onConflict: "user_id,course_id" }
                );
                if (writeError) throw writeError;
                await refresh();
            } catch {
                if (mounted.current && activeUserId.current === userId) setError("완료 기록을 저장하지 못했습니다.");
            }
        }
    }, [isSupabase, userId, refresh, saveGuest]);

    const updateStreak = useCallback(() => {
        if (!canUseGuestProgress()) {
            void refresh();
            return;
        }
        saveGuest(prev => {
            const today = new Date().toISOString().split("T")[0];
            if (prev.lastActiveDate === today) return prev;
            const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0];
            const streak = prev.lastActiveDate === yesterday ? prev.streak + 1 : 1;
            const best_streak = Math.max(prev.best_streak, streak);
            const next = { ...prev, streak, best_streak, lastActiveDate: today };
            return next;
        });
    }, [refresh, saveGuest]);

    const updateGoal = useCallback(async (id: string, current: number) => {
        if (canUseGuestProgress()) saveGuest(prev => {
            const goals = prev.goals.map(g =>
                g.id === id ? { ...g, current, progress: Math.min(100, Math.round((current / g.target) * 100)) } : g
            );
            const next = { ...prev, goals };
            return next;
        });
        if (isSupabase && userId) {
            try {
                const sb = createClient();
                const { error: writeError } = await sb.from("user_goals").update({ current }).eq("id", id).eq("user_id", userId);
                if (writeError) throw writeError;
                await refresh();
            } catch {
                if (mounted.current && activeUserId.current === userId) setError("목표 기록을 저장하지 못했습니다.");
            }
        }
    }, [isSupabase, userId, refresh, saveGuest]);

    const logActivity = useCallback(async (action: string, xpEarned: number = 0, icon: string = "check_circle") => {
        if (isSupabase && userId) {
            try {
                const sb = createClient();
                await sb.from("activity_log").insert({ user_id: userId, action, xp_earned: xpEarned, icon });
            } catch { /* silent */ }
        }
    }, [isSupabase, userId]);

    return {
        progress,
        addXP,
        completeChallenge,
        completeCourse,
        updateStreak,
        updateGoal,
        update,
        logActivity,
        isSupabase,
        loading,
        error,
        hasLoaded,
        refresh,
    };
}
