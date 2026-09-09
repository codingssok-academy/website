"use client";
import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { GAMIFICATION_CACHE_CHANGED, hasGamificationOwner, normalizeServerStreak, readOwnedGamificationCache, writeOwnedGamificationCache } from "@/lib/gamification-sync";

/* ═══════════════════════════════════════
   스트릭 시스템 — 연속 학습일 추적
   + 아이스 아이템 (스트릭 프리즈)
   localStorage 기반
   ═══════════════════════════════════════ */

export interface StreakData {
    currentStreak: number;
    longestStreak: number;
    lastActiveDate: string;       // ISO date string (YYYY-MM-DD)
    activeDates: string[];        // all active dates
    iceItems: number;             // freeze items
    frozenDates: string[];        // dates saved by ice
    totalDays: number;
}

const STORAGE_KEY = "codingssok_streak";
const ICE_PRICE_XP = 500;

function getToday(): string {
    return new Date().toISOString().slice(0, 10);
}

function getYesterday(): string {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
}

/** Get dates for the last N days */
export function getLastNDays(n: number): string[] {
    const dates: string[] = [];
    for (let i = n - 1; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        dates.push(d.toISOString().slice(0, 10));
    }
    return dates;
}

function loadStreak(owner: string | null): StreakData {
    try {
        const raw = readOwnedGamificationCache(owner, STORAGE_KEY);
        return normalizeServerStreak(raw ? JSON.parse(raw) : null);
    } catch { return normalizeServerStreak(null); }
}

export function useStreak() {
    const { user, loading } = useAuth();
    const owner = !loading && user ? user.id : null;
    const [snapshot, setSnapshot] = useState(() => ({ owner, data: loadStreak(owner) }));
    // Render-time masking prevents even one frame of the previous account's state.
    const streak = snapshot.owner === owner && hasGamificationOwner(owner) ? snapshot.data : loadStreak(owner);

    useEffect(() => {
        const reload = () => setSnapshot({ owner, data: loadStreak(owner) });
        window.addEventListener(GAMIFICATION_CACHE_CHANGED, reload);
        window.addEventListener("storage", reload);
        return () => {
            window.removeEventListener(GAMIFICATION_CACHE_CHANGED, reload);
            window.removeEventListener("storage", reload);
        };
    }, [owner]);
    useEffect(() => {
        if (snapshot.owner === owner) writeOwnedGamificationCache(owner, STORAGE_KEY, JSON.stringify(snapshot.data));
    }, [owner, snapshot]);
    const setStreak = useCallback((update: (previous: StreakData) => StreakData) => {
        if (!hasGamificationOwner(owner)) return;
        setSnapshot(current => ({ owner, data: update(current.owner === owner ? current.data : loadStreak(owner)) }));
    }, [owner]);

    // Check in today (called when user does any learning activity)
    const checkIn = useCallback(() => {
        setStreak(prev => {
            const today = getToday();
            if (prev.lastActiveDate === today) return prev; // already checked in

            const yesterday = getYesterday();
            let newStreak = prev.currentStreak;
            const newActiveDates = [...prev.activeDates];

            if (prev.lastActiveDate === yesterday || prev.lastActiveDate === "") {
                // Continuing streak
                newStreak += 1;
            } else if (prev.frozenDates.includes(yesterday)) {
                // Yesterday was frozen — streak continues
                newStreak += 1;
            } else {
                // Streak broken — but check if we can auto-freeze
                newStreak = 1;
            }

            if (!newActiveDates.includes(today)) {
                newActiveDates.push(today);
            }

            return {
                ...prev,
                currentStreak: newStreak,
                longestStreak: Math.max(prev.longestStreak, newStreak),
                lastActiveDate: today,
                activeDates: newActiveDates,
                totalDays: newActiveDates.length,
            };
        });
    }, [setStreak]);

    // Use ice item to freeze a missed day
    const useIce = useCallback(() => {
        setStreak(prev => {
            if (prev.iceItems <= 0) return prev;
            const yesterday = getYesterday();
            return {
                ...prev,
                iceItems: prev.iceItems - 1,
                frozenDates: [...prev.frozenDates, yesterday],
            };
        });
    }, [setStreak]);

    // Purchase ice with XP (Supabase 연동)
    const purchaseIce = useCallback(async (userId?: string) => {
        if (!hasGamificationOwner(owner) || (userId && userId !== owner)) return;
        setStreak(prev => ({
            ...prev,
            iceItems: prev.iceItems + 1,
        }));
        // Supabase에 아이스 구매 기록
        if (userId) {
            try {
                const { createClient } = await import("@/lib/supabase");
                const sb = createClient();
                await sb.from("store_purchases").insert({
                    user_id: userId,
                    item_id: "streak_ice",
                    item_name: "스트릭 아이스",
                    xp_cost: ICE_PRICE_XP,
                });
            } catch { /* silent */ }
        }
    }, [owner, setStreak]);

    // Check if streak is at risk (last active was yesterday, not today yet)
    const isAtRisk = streak.lastActiveDate !== getToday() && streak.currentStreak > 0;
    const isBroken = streak.lastActiveDate !== getToday() && streak.lastActiveDate !== getYesterday() && streak.currentStreak > 0;

    // Get streak badge
    const badge = streak.currentStreak >= 100 ? { level: "gold" as const, label: "골드", color: "#F59E0B" }
        : streak.currentStreak >= 30 ? { level: "silver" as const, label: "실버", color: "#94a3b8" }
            : streak.currentStreak >= 7 ? { level: "bronze" as const, label: "브론즈", color: "#CD7F32" }
                : null;

    return {
        streak, checkIn, useIce, purchaseIce,
        isAtRisk, isBroken, badge,
        ICE_PRICE_XP,
    };
}
