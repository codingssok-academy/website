"use client";
import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase";

const localKey = (userId: string | undefined, courseId: string) =>
    `codingssok_completed_v2:${JSON.stringify([userId || "guest", courseId])}`;
const safeUnits = (value: unknown): string[] => Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string") : [];
function readLocal(key: string) {
    try { return new Set(safeUnits(JSON.parse(localStorage.getItem(key) || "[]"))); }
    catch { return new Set<string>(); }
}
type Status = "idle" | "saving" | "saved" | "local" | "error";

export function useStudyProgress(userId: string | undefined, courseId: string) {
    const supabase = useMemo(() => createClient(), []);
    const key = localKey(userId, courseId);
    const [snapshot, setSnapshot] = useState(() => ({ key, units: readLocal(key), status: "idle" as Status }));
    const completedUnits = useMemo(() => snapshot.key === key ? snapshot.units : new Set<string>(), [snapshot, key]);
    const saveStatus = snapshot.key === key ? snapshot.status : "idle";
    const generation = useRef(0);
    const writeQueue = useRef(Promise.resolve());

    useEffect(() => {
        let cancelled = false;
        const start = ++generation.current;
        void (async () => {
            let units = readLocal(key);
            try {
                if (userId) {
                    const { data, error } = await supabase.from("user_course_progress")
                        .select("completed_lessons").eq("user_id", userId).eq("course_id", courseId).maybeSingle();
                    if (!error && data) units = new Set(safeUnits(data.completed_lessons));
                }
            } catch { /* Retain only this student's scoped cache. */ }
            if (cancelled || generation.current !== start) return;
            setSnapshot({ key, units, status: "idle" });
        })();
        return () => { cancelled = true; };
    }, [userId, courseId, key, supabase]);

    const setUnitCompleted = useCallback(async (unitId: string, completed: boolean, totalUnits?: number) => {
        ++generation.current;
        const next = new Set(completedUnits);
        if (completed) next.add(unitId); else next.delete(unitId);
        let localSaved = false;
        try { localStorage.setItem(key, JSON.stringify([...next])); localSaved = true; } catch {}
        setSnapshot({ key, units: next, status: userId ? "saving" : localSaved ? "local" : "error" });
        if (!userId) return { savedToCloud: false, savedLocally: localSaved };
        const persist = async () => {
            try {
                const patch = {
                    completed_lessons: [...next],
                    ...(totalUnits && totalUnits > 0 ? { progress: Math.min(100, Math.round(next.size / totalUnits * 100)) } : {}),
                };
                // Identity and timestamps are not writable update columns in fresh mode.
                const updateExisting = () => supabase.from("user_course_progress")
                    .update(patch).eq("user_id", userId).eq("course_id", courseId).select("course_id");
                const updated = await updateExisting();
                if (updated.error) return false;
                if (updated.data?.length === 1 && updated.data[0].course_id === courseId) return true;
                if (!Array.isArray(updated.data) || updated.data.length !== 0) return false;

                const inserted = await supabase.from("user_course_progress")
                    .insert({ user_id: userId, course_id: courseId, ...patch }).select("course_id");
                if (inserted.error?.code === "23505") {
                    // Another request may have created this course after our empty update.
                    const retried = await updateExisting();
                    return !retried.error && retried.data?.length === 1 && retried.data[0].course_id === courseId;
                }
                return !inserted.error && inserted.data?.length === 1 && inserted.data[0].course_id === courseId;
            } catch { return false; }
        };
        const pending = writeQueue.current.then(persist, persist);
        writeQueue.current = pending.then(() => {});
        const saved = await pending;
        setSnapshot(current => current.key === key && current.units === next
            ? { ...current, status: saved ? "saved" : localSaved ? "local" : "error" } : current);
        return { savedToCloud: saved, savedLocally: localSaved };
    }, [completedUnits, userId, courseId, key, supabase]);
    const toggleUnit = useCallback((unitId: string) => {
        void setUnitCompleted(unitId, !completedUnits.has(unitId));
    }, [completedUnits, setUnitCompleted]);
    return { completedUnits, toggleUnit, setUnitCompleted, saveStatus };
}
