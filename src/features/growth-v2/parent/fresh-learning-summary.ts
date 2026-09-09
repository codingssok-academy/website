import type { SupabaseClient } from "@supabase/supabase-js";

const DAY_MS = 86_400_000;
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_COURSES = 200;
const ACTIVITY_PAGE_SIZE = 200;
const MAX_ACTIVITIES = 2000;
const XP_PAGE_SIZE = 200;
const MAX_XP_RECORDS = 2000;

export type FreshCourseSummary = {
    courseId: string;
    progress: number;
    completedLessonsCount: number;
    isCompleted: boolean;
    updatedAt: string;
};
export type FreshActivitySummary = {
    event_type: string;
    course_title: string | null;
    unit_title: string | null;
    page_title: string | null;
    duration_seconds: number | null;
    created_at: string;
};
export type FreshXpHistory = {
    action_type: string;
    xp_amount: number;
    created_at: string;
};

export function seoulDate(value: string | number) {
    const milliseconds = typeof value === "number" ? value : Date.parse(value);
    return new Date(milliseconds + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
}

export function freshLearningPeriod(now: number) {
    const periodEnd = seoulDate(now);
    const periodStart = seoulDate(now - 29 * DAY_MS);
    return {
        scope: "last_30_days" as const,
        periodStart,
        periodEnd,
        timeZone: "Asia/Seoul" as const,
        fromIso: new Date(`${periodStart}T00:00:00+09:00`).toISOString(),
        untilIso: new Date(now).toISOString(),
    };
}

type ReadResult<T> = { data: T[]; error: boolean };
const validDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const nullableText = (value: unknown): value is string | null => value === null || typeof value === "string";
const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};

// Call only with the auth_user_id of the student selected by the signed session/RLS resolver.
export async function readFreshCourseSummaries(service: SupabaseClient, userId: string): Promise<ReadResult<FreshCourseSummary>> {
    try {
        const { data, error } = await service.from("user_course_progress")
            .select("user_id,course_id,progress,completed_lessons,is_completed,updated_at")
            .eq("user_id", userId).order("course_id", { ascending: true }).limit(MAX_COURSES + 1)
            .abortSignal(AbortSignal.timeout(4000));
        if (error || !Array.isArray(data) || data.length > MAX_COURSES) throw new Error();
        const seen = new Set<string>();
        const courses = data.map(value => {
            const row = object(value);
            if (row.user_id !== userId || typeof row.course_id !== "string" || !row.course_id.trim()
                || seen.has(row.course_id) || typeof row.progress !== "number" || !Number.isInteger(row.progress)
                || row.progress < 0 || row.progress > 100 || typeof row.is_completed !== "boolean"
                || !validDate(row.updated_at) || !Array.isArray(row.completed_lessons)
                || row.completed_lessons.some(unit => typeof unit !== "string")) throw new Error();
            seen.add(row.course_id);
            return {
                courseId: row.course_id, progress: row.progress,
                completedLessonsCount: new Set(row.completed_lessons).size,
                isCompleted: row.is_completed, updatedAt: row.updated_at,
            };
        });
        return { data: courses, error: false };
    } catch { return { data: [], error: true }; }
}

export async function readFreshLearningActivities(
    service: SupabaseClient, userId: string, period: ReturnType<typeof freshLearningPeriod>,
): Promise<ReadResult<FreshActivitySummary>> {
    try {
        const activities: FreshActivitySummary[] = [];
        const seen = new Set<string>();
        const deadline = Date.now() + 20_000;
        for (let offset = 0; offset <= MAX_ACTIVITIES; offset += ACTIVITY_PAGE_SIZE) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error();
            // The final one-row probe distinguishes exactly-at-cap from truncated history.
            const size = Math.min(ACTIVITY_PAGE_SIZE, MAX_ACTIVITIES - offset + 1);
            const { data, error } = await service.from("student_activity_log")
                .select("id,user_id,event_type,course_title,unit_title,page_title,duration_seconds,created_at")
                .eq("user_id", userId).gte("created_at", period.fromIso).lt("created_at", period.untilIso)
                .order("created_at", { ascending: false }).order("id", { ascending: false })
                .range(offset, offset + size - 1).abortSignal(AbortSignal.timeout(Math.min(4000, remaining)));
            if (error || !Array.isArray(data) || data.length > size || activities.length + data.length > MAX_ACTIVITIES) throw new Error();
            for (const value of data) {
                const row = object(value);
                if (row.user_id !== userId || typeof row.id !== "string" || !row.id || seen.has(row.id)
                    || typeof row.event_type !== "string" || !nullableText(row.course_title)
                    || !nullableText(row.unit_title) || !nullableText(row.page_title) || !validDate(row.created_at)
                    || Date.parse(row.created_at) < Date.parse(period.fromIso) || Date.parse(row.created_at) >= Date.parse(period.untilIso)
                    || (row.duration_seconds !== null && (typeof row.duration_seconds !== "number"
                        || !Number.isInteger(row.duration_seconds) || row.duration_seconds < 0 || row.duration_seconds > 86400))) throw new Error();
                seen.add(row.id);
                activities.push({
                    event_type: row.event_type, course_title: row.course_title, unit_title: row.unit_title,
                    page_title: row.page_title, duration_seconds: row.duration_seconds, created_at: row.created_at,
                });
            }
            if (data.length < size) return { data: activities, error: false };
        }
        throw new Error();
    } catch { return { data: [], error: true }; }
}

// Read every row in the same KST period as learning time, or fail rather than
// presenting a truncated sum. Internal row/owner IDs never enter the response.
export async function readFreshXpHistory(
    service: SupabaseClient, userId: string, period: ReturnType<typeof freshLearningPeriod>,
): Promise<ReadResult<FreshXpHistory>> {
    try {
        const history: FreshXpHistory[] = [];
        const seen = new Set<string>();
        const deadline = Date.now() + 20_000;
        for (let offset = 0; offset <= MAX_XP_RECORDS; offset += XP_PAGE_SIZE) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error();
            const size = Math.min(XP_PAGE_SIZE, MAX_XP_RECORDS - offset + 1);
            const { data, error } = await service.from("xp_history")
                .select("id,user_id,action_type,xp_amount,created_at")
                .eq("user_id", userId).gte("created_at", period.fromIso).lt("created_at", period.untilIso)
                .order("created_at", { ascending: false }).order("id", { ascending: false })
                .range(offset, offset + size - 1).abortSignal(AbortSignal.timeout(Math.min(4000, remaining)));
            if (error || !Array.isArray(data) || data.length > size || history.length + data.length > MAX_XP_RECORDS) throw new Error();
            for (const value of data) {
                const row = object(value);
                if (row.user_id !== userId || typeof row.id !== "string" || !row.id || seen.has(row.id)
                    || typeof row.action_type !== "string" || !row.action_type.trim()
                    || typeof row.xp_amount !== "number" || !Number.isInteger(row.xp_amount)
                    // PostgreSQL integer bounds keep all 2,000-row sums exact, including penalties.
                    || row.xp_amount < -2_147_483_648 || row.xp_amount > 2_147_483_647
                    || !validDate(row.created_at) || Date.parse(row.created_at) < Date.parse(period.fromIso)
                    || Date.parse(row.created_at) >= Date.parse(period.untilIso)) throw new Error();
                seen.add(row.id);
                history.push({ action_type: row.action_type, xp_amount: row.xp_amount, created_at: row.created_at });
            }
            if (data.length < size) return { data: history, error: false };
        }
        throw new Error();
    } catch { return { data: [], error: true }; }
}

// Lifetime XP is deliberately not calculated here: user_progress is authoritative.
export function summarizeFreshXp(history: FreshXpHistory[], period: ReturnType<typeof freshLearningPeriod>) {
    const byDate = new Map<string, number>();
    for (const row of history) {
        const date = seoulDate(row.created_at);
        byDate.set(date, (byDate.get(date) ?? 0) + row.xp_amount);
    }
    const weekly = Array.from({ length: 7 }, (_, index) => {
        const date = seoulDate(Date.parse(period.untilIso) - (6 - index) * DAY_MS);
        return { date, xp: byDate.get(date) ?? 0 };
    });
    return { today: byDate.get(period.periodEnd) ?? 0, weekly };
}
