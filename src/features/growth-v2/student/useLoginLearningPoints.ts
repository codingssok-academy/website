"use client";

/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useRef, useState } from "react";
import { checkAttendance } from "@/lib/xp-client";

const pending = new Map<string, Promise<unknown>>();
const confirmed = new Map<string, string>();
const todayInSeoul = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
const storageKey = (userId: string) => `codingssok_login_learning_points:${userId}`;

function wasConfirmed(userId: string, day: string) {
    if (confirmed.get(userId) === day) return true;
    try { return localStorage.getItem(storageKey(userId)) === day; } catch { return false; }
}

// This confirms login XP only. It never writes monthly attendance or a shared local streak.
export function useLoginLearningPoints(userId: string | undefined) {
    const [state, setState] = useState({ key: "", loading: false, error: null as string | null, checked: false });
    const generation = useRef(0);
    const day = todayInSeoul();
    const key = userId ? `${userId}:${day}` : "";

    const retry = useCallback(async () => {
        if (!userId) return;
        const requestedDay = todayInSeoul();
        const requestedKey = `${userId}:${requestedDay}`;
        const requestGeneration = generation.current;
        if (wasConfirmed(userId, requestedDay)) {
            setState({ key: requestedKey, loading: false, error: null, checked: true });
            return;
        }
        setState({ key: requestedKey, loading: true, error: null, checked: false });
        try {
            let request = pending.get(requestedKey);
            if (!request) {
                request = checkAttendance(userId);
                pending.set(requestedKey, request);
                void request.finally(() => {
                    if (pending.get(requestedKey) === request) pending.delete(requestedKey);
                }).catch(() => {});
            }
            await request;
            if (generation.current !== requestGeneration || todayInSeoul() !== requestedDay) return;
            confirmed.set(userId, requestedDay);
            try { localStorage.setItem(storageKey(userId), requestedDay); } catch { /* optional cache */ }
            setState({ key: requestedKey, loading: false, error: null, checked: true });
        } catch {
            if (generation.current !== requestGeneration) return;
            setState({ key: requestedKey, loading: false, error: "로그인 학습 포인트 저장을 확인하지 못했습니다.", checked: false });
        }
    }, [userId]);

    useEffect(() => {
        generation.current += 1;
        void retry();
        const onFocus = () => void retry();
        const onVisibility = () => { if (document.visibilityState === "visible") void retry(); };
        // A new Korean calendar day is checked while the page remains open.
        const timer = window.setInterval(() => {
            if (userId && !wasConfirmed(userId, todayInSeoul()) && todayInSeoul() !== day) void retry();
        }, 60_000);
        window.addEventListener("focus", onFocus);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            generation.current += 1;
            window.clearInterval(timer);
            window.removeEventListener("focus", onFocus);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [userId, day, retry]);

    return {
        loading: !!userId && (state.key !== key || state.loading),
        error: state.key === key ? state.error : null,
        checked: state.key === key && state.checked,
        retry,
    };
}
