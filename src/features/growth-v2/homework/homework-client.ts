export interface HomeworkItem {
    id: string;
    source?: "supabase" | "notion";
    student_id?: string;
    student_name: string;
    title: string;
    description: string | null;
    due_date: string | null;
    status: "pending" | "completed" | "overdue";
    assigned_at: string;
    completed_at: string | null;
    files?: { name: string; url: string; type: string }[];
}

export interface HomeworkPage {
    homeworks: HomeworkItem[];
    pendingCount: number;
    freshMode: boolean;
    truncated: boolean;
    nextOffset: number | null;
}

export async function homeworkRequest(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
    const response = await fetch(url, { ...init, cache: "no-store" });
    if (!response.ok) throw new Error("숙제 요청에 실패했습니다.");
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("숙제 응답을 확인할 수 없습니다.");
    return data as Record<string, unknown>;
}

export function parseHomeworkPage(data: Record<string, unknown>): HomeworkPage {
    if (!Array.isArray(data.homeworks) || !data.homeworks.every(value => {
        if (!value || typeof value !== "object") return false;
        const row = value as Record<string, unknown>;
        return typeof row.id === "string" && typeof row.title === "string"
            && typeof row.student_name === "string" && typeof row.assigned_at === "string"
            && ["pending", "completed", "overdue"].includes(String(row.status))
            && (row.description == null || typeof row.description === "string")
            && (row.due_date == null || typeof row.due_date === "string")
            && (row.completed_at == null || typeof row.completed_at === "string");
    })) throw new Error("숙제 목록을 확인할 수 없습니다.");
    if (typeof data.pendingCount !== "number" || !Number.isInteger(data.pendingCount) || data.pendingCount < 0) {
        throw new Error("숙제 개수를 확인할 수 없습니다.");
    }
    const nextOffset = data.nextOffset == null ? null : data.nextOffset;
    if (nextOffset !== null && (typeof nextOffset !== "number" || !Number.isInteger(nextOffset) || nextOffset <= 0)) {
        throw new Error("다음 숙제 목록을 확인할 수 없습니다.");
    }
    return {
        homeworks: data.homeworks as HomeworkItem[], pendingCount: data.pendingCount,
        freshMode: data.freshMode === true || data.source === "native-growth",
        truncated: data.truncated === true, nextOffset: nextOffset as number | null,
    };
}

export const homeworkJson = (body: unknown, method = "POST"): RequestInit => ({
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
