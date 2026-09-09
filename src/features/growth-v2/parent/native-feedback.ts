import type { SupabaseClient } from "@supabase/supabase-js";

export const NATIVE_FEEDBACK_LIMIT = 100;
const MAX_PUBLIC_TEXT_LENGTH = 250_000;
const PUBLIC_FIELDS = "id,student_id,period_month,class_snapshot,learned_concepts,strengths,next_goal,lesson_summary,parent_message,status,published_at,updated_at";
const VERSION_FIELDS = "id,student_id,status,published_at,updated_at";
const uuid = (value: unknown): value is string => typeof value === "string"
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const dateTime = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};

export class NativeFeedbackError extends Error {
    constructor(public readonly reason: "unavailable" | "invalid" | "changed" | "limit") {
        super("Native feedback could not be verified");
    }
}

export interface NativeParentFeedback {
    id: string;
    date: string;
    status: "완료";
    source: "native-growth";
    studentName: string;
    contentLearned: string;
    homework: string;
    attitude: string;
    understanding: string;
    notes: string;
    files: { name: string; url: string; type: string }[];
}

function publicText(row: Record<string, unknown>, field: string) {
    const value = row[field];
    if (typeof value !== "string" || value.length > 8000) throw new NativeFeedbackError("invalid");
    return value.trim();
}

// The caller must first resolve one active child through the signed parent IDs
// or the approved staff user's RLS scope. Never look up a record by child name.
export async function readNativeParentFeedback(
    service: SupabaseClient,
    student: { id: string; name: string; status: string },
): Promise<NativeParentFeedback[]> {
    if (!uuid(student.id) || student.status !== "active" || !student.name.trim()) throw new NativeFeedbackError("invalid");
    try {
        const { data, error } = await service.from("student_growth_records")
            .select(PUBLIC_FIELDS).eq("student_id", student.id).eq("status", "published")
            .order("period_month", { ascending: false }).order("published_at", { ascending: false }).order("id", { ascending: false })
            .limit(NATIVE_FEEDBACK_LIMIT + 1).abortSignal(AbortSignal.timeout(4000));
        if (error || !Array.isArray(data)) throw new NativeFeedbackError("unavailable");
        if (data.length > NATIVE_FEEDBACK_LIMIT) throw new NativeFeedbackError("limit");
        const versions = new Map<string, { publishedAt: string; updatedAt: string }>();
        const rows = data.map(object);
        let publicTextLength = 0;
        const feedbacks = rows.map(row => {
            if (!uuid(row.id) || versions.has(row.id) || row.student_id !== student.id || row.status !== "published"
                || typeof row.period_month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(row.period_month)
                || !dateTime(row.published_at) || !dateTime(row.updated_at)
                || (row.class_snapshot !== null && (typeof row.class_snapshot !== "string" || row.class_snapshot.length > 80))) {
                throw new NativeFeedbackError("invalid");
            }
            versions.set(row.id, { publishedAt: row.published_at, updatedAt: row.updated_at });
            const concepts = publicText(row, "learned_concepts");
            const summary = publicText(row, "lesson_summary");
            const feedback = {
                id: row.id, date: row.period_month, status: "완료" as const, source: "native-growth" as const, studentName: student.name,
                contentLearned: [concepts, summary && summary !== concepts ? `수업 요약\n${summary}` : ""].filter(Boolean).join("\n\n"),
                homework: publicText(row, "next_goal"), attitude: "", understanding: publicText(row, "strengths"),
                notes: publicText(row, "parent_message"), files: [],
            };
            publicTextLength += feedback.contentLearned.length + feedback.homework.length + feedback.understanding.length + feedback.notes.length;
            if (publicTextLength > MAX_PUBLIC_TEXT_LENGTH) throw new NativeFeedbackError("limit");
            return feedback;
        });

        if (versions.size > 0) {
            // No persistent cache: reject the whole snapshot if publication is
            // withdrawn, replaced or edited while the public text is read.
            const check = await service.from("student_growth_records")
                .select(VERSION_FIELDS).eq("student_id", student.id).eq("status", "published")
                .in("id", [...versions.keys()]).limit(NATIVE_FEEDBACK_LIMIT + 1).abortSignal(AbortSignal.timeout(4000));
            if (check.error || !Array.isArray(check.data)) throw new NativeFeedbackError("unavailable");
            if (check.data.length !== versions.size) throw new NativeFeedbackError("changed");
            const seen = new Set<string>();
            for (const value of check.data) {
                const row = object(value);
                const original = typeof row.id === "string" ? versions.get(row.id) : undefined;
                if (!uuid(row.id) || !original || seen.has(row.id) || row.student_id !== student.id || row.status !== "published"
                    || row.published_at !== original.publishedAt || row.updated_at !== original.updatedAt) throw new NativeFeedbackError("changed");
                seen.add(row.id);
            }
        }
        return feedbacks.sort((a, b) => b.date.localeCompare(a.date)
            || Date.parse(versions.get(b.id)!.publishedAt) - Date.parse(versions.get(a.id)!.publishedAt)
            || b.id.localeCompare(a.id));
    } catch (error) {
        if (error instanceof NativeFeedbackError) throw error;
        throw new NativeFeedbackError("unavailable");
    }
}
