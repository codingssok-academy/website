"use client";

/**
 * Gamification Sync Layer
 * Reads server-owned gamification data for cross-device display.
 * Browser caches must never overwrite the protected progress summary.
 *
 * localStorage keys synced:
 *   codingssok_streak        -> user_progress.streak_data (JSONB)
 *   codingssok_badges        <- user_badges table (read only)
 *   codingssok_hints         -> user_progress.hints_count (integer)
 *   codingssok_xp_boost      -> user_progress.xp_boost_data (JSONB)
 *   codingssok_profile_effects -> user_progress.profile_effects (JSONB)
 *   codingssok_code_runs     -> user_progress.total_code_runs (integer)
 */

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase";
import type { StreakData } from "@/hooks/useStreak";

// ── localStorage helpers ──

function lsGet(key: string): string | null {
    if (typeof window === "undefined") return null;
    try { return localStorage.getItem(key); } catch { return null; }
}

function lsSet(key: string, value: string) {
    if (typeof window === "undefined") return;
    try { localStorage.setItem(key, value); } catch { /* silent */ }
}

const OWNER_KEY = "codingssok_gamification_user";
export const GAMIFICATION_CACHE_CHANGED = "codingssok-gamification-cache-changed";
const CACHE_KEYS = ["codingssok_streak", "codingssok_hints", "codingssok_xp_boost", "codingssok_profile_effects", "codingssok_code_runs", "codingssok_badges"];

export function hasGamificationOwner(userId: string | null) {
    return Boolean(userId && lsGet(OWNER_KEY) === userId);
}

export function readOwnedGamificationCache(userId: string | null, key: string) {
    return hasGamificationOwner(userId) ? lsGet(key) : null;
}

export function writeOwnedGamificationCache(userId: string | null, key: string, value: string) {
    if (hasGamificationOwner(userId)) lsSet(key, value);
}

function notifyCache(userId: string | null) {
    window.dispatchEvent(new CustomEvent(GAMIFICATION_CACHE_CHANGED, { detail: { userId } }));
}

function prepareCacheOwner(userId: string | null) {
    if (lsGet(OWNER_KEY) === (userId || "")) return;
    for (const key of CACHE_KEYS) {
        try { localStorage.removeItem(key); } catch { /* optional cache */ }
    }
    if (userId) {
        try { localStorage.removeItem(`codingssok_gamification_synced_at:${userId}`); } catch { /* optional cache */ }
    }
    lsSet(OWNER_KEY, userId || "");
    notifyCache(userId);
}

// A new account has streak_data={}; widgets require complete arrays and counters.
export function normalizeServerStreak(value: unknown): StreakData {
    const row = value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown> : {};
    const count = (input: unknown) => typeof input === "number" && Number.isSafeInteger(input) && input >= 0 ? input : 0;
    const dates = (input: unknown): string[] => Array.isArray(input)
        ? [...new Set(input.filter((date): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)))] : [];
    return {
        currentStreak: count(row.currentStreak), longestStreak: count(row.longestStreak),
        lastActiveDate: typeof row.lastActiveDate === "string" ? row.lastActiveDate : "",
        activeDates: dates(row.activeDates), frozenDates: dates(row.frozenDates),
        iceItems: count(row.iceItems), totalDays: count(row.totalDays),
    };
}

// Compatibility entry point: legacy callers now refresh, never push local totals.
export async function syncGamificationToSupabase(userId: string): Promise<void> {
    await syncGamificationFromSupabase(userId);
}

// ── Pull: Supabase -> localStorage ──

export async function syncGamificationFromSupabase(userId: string): Promise<void> {
    if (typeof window === "undefined" || !userId) return;

    try {
        const supabase = createClient();
        const initialAuth = await supabase.auth.getUser();
        if (initialAuth.error || initialAuth.data.user?.id !== userId) return;
        // Clear another account's rewards even if this account's next read fails.
        prepareCacheOwner(userId);

        // Fetch gamification columns from user_progress
        const { data: up, error } = await supabase
            .from("user_progress")
            .select("streak_data, hints_count, xp_boost_data, profile_effects, total_code_runs, gamification_synced_at")
            .eq("user_id", userId)
            .single();

        if (error || !up) return;

        // A delayed read from a signed-out account cannot replace the next user's cache.
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || user?.id !== userId) return;
        const sameOwner = lsGet(OWNER_KEY) === userId;

        const serverTime = up.gamification_synced_at ? new Date(up.gamification_synced_at).getTime() : 0;

        // Check local timestamp to avoid overwriting newer local data
        const localSyncRaw = lsGet(`codingssok_gamification_synced_at:${userId}`);
        const localTime = localSyncRaw ? new Date(localSyncRaw).getTime() : 0;

        if (sameOwner && serverTime > 0 && serverTime <= localTime) return;

        // Empty/zero server values also clear the previous account's local rewards.
        lsSet("codingssok_streak", JSON.stringify(normalizeServerStreak(up.streak_data)));
        lsSet("codingssok_hints", String(up.hints_count ?? 0));
        lsSet("codingssok_xp_boost", JSON.stringify(up.xp_boost_data || {}));
        lsSet("codingssok_profile_effects", JSON.stringify(up.profile_effects || []));
        lsSet("codingssok_code_runs", String(up.total_code_runs ?? 0));
        if (!sameOwner) lsSet("codingssok_badges", "[]");
        lsSet(OWNER_KEY, userId);
        notifyCache(userId);

        // Fetch badges from user_badges table
        const { data: badges } = await supabase
            .from("user_badges")
            .select("badge_name")
            .eq("user_id", userId);

        const currentAuth = await supabase.auth.getUser();
        if (currentAuth.error || currentAuth.data.user?.id !== userId || lsGet(OWNER_KEY) !== userId) return;
        if (badges) {
            const serverBadges = (badges as { badge_name: string }[]).map((b) => b.badge_name);
            lsSet("codingssok_badges", JSON.stringify(serverBadges));
        }

        // Update local sync timestamp
        lsSet(`codingssok_gamification_synced_at:${userId}`, up.gamification_synced_at || "");
        notifyCache(userId);
    } catch {
        // Silent — don't block UI on sync failure
    }
}

// ── Hook: auto-sync on mount + interval ──

const SYNC_INTERVAL_MS = 60_000; // 60 seconds

export function useGamificationSync(userId: string | null) {
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    useEffect(() => {
        prepareCacheOwner(userId);
        if (!userId) return;

        // Pull from server on mount (new device / fresh login)
        syncGamificationFromSupabase(userId);

        // Refresh server-owned state periodically. There is no browser write path.
        intervalRef.current = setInterval(() => {
            syncGamificationFromSupabase(userId);
        }, SYNC_INTERVAL_MS);

        return () => {
            if (intervalRef.current) {
                clearInterval(intervalRef.current);
                intervalRef.current = null;
            }
        };
    }, [userId]);
}
