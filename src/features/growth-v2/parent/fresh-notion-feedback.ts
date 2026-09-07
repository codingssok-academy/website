import { getNotionFeedbackHeaders } from "@/lib/notion-feedback";
import type { NotionFeedbackConnection } from "./notion-feedback-config";

type Json = Record<string, unknown>;
const record = (value: unknown): Json => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
const text = (value: unknown) => typeof value === "string" ? value : "";
const uuid = (value: unknown) => {
    const valueText = text(value).trim();
    return /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(valueText)
        ? valueText.replaceAll("-", "").toLowerCase() : "";
};
const richText = (value: unknown) => Array.isArray(value)
    ? value.map(item => text(record(item).plain_text)).join("") : "";

export class FreshNotionFeedbackError extends Error {
    constructor(public readonly reason: "unavailable" | "timeout" | "changed" | "invalid") {
        super("Fresh feedback could not be verified");
    }
}

export interface FreshNotionFeedback {
    id: string;
    date: string | null;
    status: "완료";
    studentName: string;
    contentLearned: string;
    homework: string;
    attitude: string;
    understanding: string;
    notes: string;
    files: { name: string; url: string; type: string; blockId?: string }[];
}

function isPublishedForStudent(page: Json, studentId: string, databaseId: string) {
    const props = record(page.properties);
    const owner = record(props["학생 ID"]);
    const status = record(props["피드백 상태"]);
    const published = record(props["학부모 공개"]);
    const parent = record(page.parent);
    return page.object === "page" && Boolean(uuid(page.id))
        && page.archived === false && page.in_trash !== true
        && parent.type === "database_id" && uuid(parent.database_id) === uuid(databaseId)
        && owner.type === "rich_text" && uuid(richText(owner.rich_text)) === uuid(studentId)
        && status.type === "status" && record(status.status).name === "완료"
        && published.type === "checkbox" && published.checkbox === true
        && Boolean(text(page.last_edited_time)) && Number.isFinite(Date.parse(text(page.last_edited_time)));
}

const publicSections: Record<string, keyof Pick<FreshNotionFeedback, "contentLearned" | "homework" | "attitude" | "understanding" | "notes">> = {
    "배운 내용": "contentLearned", "학습 내용": "contentLearned", "수업 내용": "contentLearned",
    "과제": "homework", "숙제": "homework", "다음 과제": "homework",
    "수업 태도": "attitude", "태도": "attitude",
    "이해도 및 성취도": "understanding", "이해도": "understanding", "성취도": "understanding",
    "학부모 안내": "notes",
};

function publicFile(block: Json): FreshNotionFeedback["files"][number] | null {
    const type = text(block.type);
    if (!["file", "pdf", "image"].includes(type)) return null;
    const data = record(block[type]);
    const url = text(record(data.file).url) || text(record(data.external).url);
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    } catch { return null; }
    return {
        name: text(data.name) || richText(data.caption) || "첨부파일", url, type,
        ...(uuid(block.id) ? { blockId: text(block.id) } : {}),
    };
}

// Call only after the signed session/RLS resolver has selected one active student.
// No name lookup, legacy fallback, raw Notion properties or page URL is returned.
export async function readFreshNotionFeedback(
    student: { id: string; name: string },
    connection: NotionFeedbackConnection,
    options: { pageId?: string } = {},
): Promise<FreshNotionFeedback[]> {
    if (!uuid(student.id) || !uuid(connection.databaseId) || !connection.apiKey
        || (options.pageId !== undefined && !uuid(options.pageId))) {
        throw new FreshNotionFeedbackError("invalid");
    }
    const headers = getNotionFeedbackHeaders(connection);
    const deadline = Date.now() + 25_000;
    async function request(path: string, body?: Json): Promise<Json> {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new FreshNotionFeedbackError("timeout");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(4000, remaining));
        try {
            const response = await fetch(`https://api.notion.com/v1/${path}`, {
                method: body ? "POST" : "GET", headers, redirect: "error", cache: "no-store", signal: controller.signal,
                ...(body ? { body: JSON.stringify(body) } : {}),
            });
            if (!response.ok) throw new FreshNotionFeedbackError("unavailable");
            return record(await response.json());
        } catch (error) {
            if (error instanceof FreshNotionFeedbackError) throw error;
            throw new FreshNotionFeedbackError(controller.signal.aborted || record(error).name === "AbortError" ? "timeout" : "unavailable");
        } finally { clearTimeout(timer); }
    }
    async function list(path: string, body?: Json): Promise<Json[]> {
        const results: Json[] = [];
        const seen = new Set<string>();
        let cursor: string | undefined;
        for (let index = 0; index < 20; index += 1) {
            const data = body
                ? await request(path, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) })
                : await request(`${path}?page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ""}`);
            if (data.object !== "list" || !Array.isArray(data.results) || typeof data.has_more !== "boolean") {
                throw new FreshNotionFeedbackError("invalid");
            }
            results.push(...data.results.map(record));
            if (!data.has_more) return results;
            cursor = text(data.next_cursor);
            if (!cursor || seen.has(cursor)) throw new FreshNotionFeedbackError("invalid");
            seen.add(cursor);
        }
        // Never return a truncated history as if it were complete.
        throw new FreshNotionFeedbackError("invalid");
    }
    const pages = options.pageId
        ? [await request(`pages/${options.pageId}`)]
        : await list(`databases/${connection.databaseId}/query`, {
        filter: { and: [
            { property: "학생 ID", rich_text: { equals: student.id } },
            { property: "피드백 상태", status: { equals: "완료" } },
            { property: "학부모 공개", checkbox: { equals: true } },
        ] },
        sorts: [{ property: "피드백 날짜", direction: "descending" }],
    });
    const allowed = pages.filter(page => isPublishedForStudent(page, student.id, connection.databaseId)
        && (!options.pageId || uuid(page.id) === uuid(options.pageId)));
    const results: FreshNotionFeedback[] = [];
    // Sequential reads avoid a request burst. A shared deadline bounds long histories.
    for (const page of allowed) {
        const pageId = text(page.id);
        const blocks = await list(`blocks/${pageId}/children`);
        const feedback: FreshNotionFeedback = {
            id: pageId, date: text(record(record(record(page.properties)["피드백 날짜"]).date).start) || null,
            status: "완료", studentName: student.name,
            contentLearned: "", homework: "", attitude: "", understanding: "", notes: "", files: [],
        };
        let section = "";
        for (const block of blocks) {
            if (block.archived === true || block.in_trash === true) continue;
            const type = text(block.type);
            const blockText = richText(record(block[type]).rich_text);
            if (type.startsWith("heading_")) {
                section = type === "heading_2" ? blockText.replace(/^\d+\.\s*/, "").trim() : "";
            } else if (["paragraph", "bulleted_list_item", "numbered_list_item"].includes(type)) {
                const field = Object.hasOwn(publicSections, section) ? publicSections[section] : null;
                if (field && blockText) feedback[field] += `${blockText}\n`;
            }
            if (section === "학부모 공개 첨부") {
                const file = publicFile(block);
                if (file) feedback.files.push(file);
            }
        }
        // Re-check after body reads: withdrawn, moved, reassigned or edited records
        // must not be returned from the earlier query snapshot.
        const current = await request(`pages/${pageId}`);
        if (uuid(current.id) !== uuid(pageId)
            || !isPublishedForStudent(current, student.id, connection.databaseId)
            || current.last_edited_time !== page.last_edited_time) {
            throw new FreshNotionFeedbackError("changed");
        }
        for (const field of ["contentLearned", "homework", "attitude", "understanding", "notes"] as const) {
            feedback[field] = feedback[field].trim();
        }
        results.push(feedback);
    }
    return results;
}
