"use client";

/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { COURSES } from "@/data/courses";

export function useDashboardCourseProgress(userId: string | undefined) {
    const supabase = useMemo(() => createClient(), []);
    const requestId = useRef(0);
    const [state, setState] = useState({ owner: userId, values: {} as Record<string, number>, loading: true, hasLoaded: false, error: null as string | null });
    const refresh = useCallback(async () => {
        const currentRequest = ++requestId.current;
        if (!userId) {
            setState({ owner: undefined, values: {}, loading: false, hasLoaded: false, error: null });
            return;
        }
        setState(previous => ({ owner: userId, values: previous.owner === userId ? previous.values : {}, hasLoaded: previous.owner === userId && previous.hasLoaded, loading: true, error: null }));
        try {
            const { data, error } = await supabase.from("user_course_progress")
                .select("course_id,progress,completed_lessons,is_completed").eq("user_id", userId);
            if (error || !Array.isArray(data)) throw new Error();
            const values: Record<string, number> = {};
            for (const row of data) {
                if (!row || typeof row.course_id !== "string" || !row.course_id.trim()) throw new Error();
                if (typeof row.progress === "number") {
                    if (!Number.isFinite(row.progress) || row.progress < 0 || row.progress > 100) throw new Error();
                    values[row.course_id] = row.progress;
                } else {
                    const completed = typeof row.completed_lessons === "number" ? row.completed_lessons
                        : Array.isArray(row.completed_lessons) ? row.completed_lessons.length : null;
                    if (completed === null || !Number.isInteger(completed) || completed < 0) throw new Error();
                    const course = COURSES.find(course => course.id === row.course_id);
                    values[row.course_id] = row.is_completed ? 100 : Math.min(100, Math.round(completed / (course?.totalUnits || 1) * 100));
                }
            }
            if (requestId.current !== currentRequest) return;
            setState({ owner: userId, values, loading: false, hasLoaded: true, error: null });
        } catch {
            if (requestId.current !== currentRequest) return;
            setState(previous => ({ ...previous, loading: false, error: "코스 진도를 불러오지 못했습니다." }));
        }
    }, [supabase, userId]);
    useEffect(() => {
        void refresh();
        return () => { requestId.current += 1; };
    }, [refresh]);
    const isCurrent = state.owner === userId;
    return { values: isCurrent ? state.values : {}, loading: !isCurrent || state.loading, hasLoaded: isCurrent && state.hasLoaded, error: isCurrent ? state.error : null, refresh };
}
