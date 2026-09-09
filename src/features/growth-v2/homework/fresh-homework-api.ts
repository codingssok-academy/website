import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

const NO_STORE = { "Cache-Control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = "id,student_id,student_name,title,description,content_type,content_url,due_date,assigned_by,assigned_at,status,completed_at";
const PAGE_SIZE = 50;
const MAX_OFFSET = 10000;
const STATUSES = new Set(["pending", "completed", "overdue"]);
const CONTENT_TYPES = new Set(["text", "link", "video", "file", "quiz", "code"]);
type Context = { client: SupabaseClient; userId: string; role: "student" | "teacher" | "admin" };
type Student = { id: string; name: string; auth_user_id: string | null; status: string };
type RecordBody = Record<string, unknown>;

class HomeworkError extends Error {
    constructor(readonly status: number, message: string) { super(message); }
}

function json(body: unknown, status = 200) {
    return NextResponse.json(body, { status, headers: NO_STORE });
}

async function respond(work: () => Promise<NextResponse>) {
    try { return await work(); } catch (error) {
        return error instanceof HomeworkError
            ? json({ error: error.message }, error.status)
            : json({ error: "숙제 처리에 실패했습니다. 잠시 후 다시 시도해주세요." }, 503);
    }
}

function failQuery(error: { code?: string } | null) {
    if (error) throw new HomeworkError(error.code === "42501" ? 403 : 503,
        error.code === "42501" ? "이 숙제에 접근할 권한이 없습니다." : "숙제 데이터를 확인하지 못했습니다. 다시 시도해주세요.");
}

function optionalText(value: unknown, max: number, label: string): string | null {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || value.length > max || value.includes("\0")) {
        throw new HomeworkError(400, `${label} 형식을 확인해주세요.`);
    }
    return value.trim() || null;
}

function optionalId(value: unknown): string | null {
    const id = optionalText(value, 36, "ID");
    if (id && !UUID.test(id)) throw new HomeworkError(400, "올바른 학생 또는 숙제 ID가 필요합니다.");
    return id?.toLowerCase() || null;
}

function validDate(value: string) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value)
        && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`))
        && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function isRecord(value: unknown): value is RecordBody {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readFilters(input: RecordBody) {
    const name = optionalText(input.student_name, 20, "학생 이름")?.replace(/\s+/g, "") || null;
    if (name && (name.length < 2 || /[<>"';&\\]/.test(name))) throw new HomeworkError(400, "학생 이름을 확인해주세요.");
    return { name, studentId: optionalId(input.student_id), authUserId: optionalId(input.user_id) };
}

async function readBody(req: NextRequest): Promise<RecordBody> {
    let body: unknown;
    try { body = await req.json(); } catch { throw new HomeworkError(400, "올바른 JSON 요청이 필요합니다."); }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HomeworkError(400, "잘못된 요청 형식입니다.");
    return body as RecordBody;
}

async function authorize(expectedUserId: unknown): Promise<Context> {
    const client = await createClient();
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) throw new HomeworkError(401, "로그인이 필요합니다.");
    if (expectedUserId !== undefined && expectedUserId !== null && expectedUserId !== user.id) {
        throw new HomeworkError(409, "계정이 변경되었습니다. 화면을 새로고침해주세요.");
    }
    const { data: profile, error: profileError } = await client.from("profiles")
        .select("role,approval_status").eq("id", user.id).abortSignal(AbortSignal.timeout(6000)).maybeSingle();
    failQuery(profileError);
    if (profile?.approval_status !== "approved" || !["student", "teacher", "admin"].includes(profile?.role)) {
        throw new HomeworkError(403, "승인된 학생 또는 교사 계정이 필요합니다.");
    }
    return { client, userId: user.id, role: profile.role };
}

// Resolve only through the authenticated client's RLS scope. Names and legacy
// auth IDs are selectors, never authority; students always get their own link.
async function resolveStudent(context: Context, input: RecordBody, required = false): Promise<Student | null> {
    const filters = readFilters(input);
    if (context.role !== "student" && !required && !filters.name && !filters.studentId && !filters.authUserId) return null;
    if (required && !filters.name && !filters.studentId && !filters.authUserId) throw new HomeworkError(400, "학생을 선택해주세요.");
    if (context.role === "student" && filters.authUserId && filters.authUserId !== context.userId) {
        throw new HomeworkError(403, "본인 숙제만 확인할 수 있습니다.");
    }
    let query = context.client.from("students").select("id,name,auth_user_id,status").eq("status", "active");
    if (context.role === "student") query = query.eq("auth_user_id", context.userId);
    else if (filters.authUserId) query = query.eq("auth_user_id", filters.authUserId);
    if (filters.studentId) query = query.eq("id", filters.studentId);
    // Canonical IDs (or the student's authenticated link) establish identity.
    // A display name must not add a raw equality condition that rejects spaces.
    if (filters.name && !filters.studentId && !filters.authUserId && context.role !== "student") query = query.eq("name", filters.name);
    const { data, error } = await query.limit(2).abortSignal(AbortSignal.timeout(6000));
    failQuery(error);
    if (!Array.isArray(data)) throw new HomeworkError(503, "학생 연결 정보를 확인하지 못했습니다.");
    if (data.length > 1) throw new HomeworkError(409, "같은 이름의 학생이 있습니다. 학생 목록에서 정확한 학생을 선택해주세요.");
    const student = data[0] as Student | undefined;
    if (!student || !UUID.test(student.id) || student.status !== "active"
        || (context.role === "student" && student.auth_user_id !== context.userId)
        || (filters.studentId && filters.studentId !== student.id)
        || (filters.name && (typeof student.name !== "string" || filters.name !== student.name.replace(/\s+/g, "")))
        || (filters.authUserId && filters.authUserId !== student.auth_user_id)) {
        throw new HomeworkError(403, "선택한 학생의 숙제에 접근할 수 없습니다.");
    }
    if (context.role === "teacher") {
        const result = await context.client.rpc("codingssok_can_manage_student", { p_student_id: student.id }).abortSignal(AbortSignal.timeout(6000));
        failQuery(result.error);
        if (result.data !== true) throw new HomeworkError(403, "담당 학생의 숙제만 관리할 수 있습니다.");
    }
    return student;
}

function pageParameters(req: NextRequest) {
    const raw = req.nextUrl.searchParams.get("offset") || "0";
    if (!/^\d{1,5}$/.test(raw) || Number(raw) > MAX_OFFSET) throw new HomeworkError(400, "조회 범위를 확인해주세요.");
    return Number(raw);
}

function homeworkRow(value: unknown): RecordBody {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new HomeworkError(503, "저장된 숙제를 확인하지 못했습니다.");
    const row = value as RecordBody;
    if (typeof row.id !== "string" || !UUID.test(row.id) || typeof row.student_id !== "string" || !UUID.test(row.student_id)
        || typeof row.title !== "string" || typeof row.student_name !== "string" || !STATUSES.has(String(row.status))) {
        throw new HomeworkError(503, "저장된 숙제 형식을 확인하지 못했습니다.");
    }
    return Object.fromEntries(FIELDS.split(",").map(key => [key, row[key] ?? null]));
}

export function getFreshHomework(req: NextRequest, completions = false) {
    return respond(async () => {
        const input = Object.fromEntries(req.nextUrl.searchParams);
        const context = await authorize(input.expected_user_id);
        const student = await resolveStudent(context, input);
        const offset = pageParameters(req);
        if (input.pending !== undefined && !["true", "false"].includes(input.pending)) throw new HomeworkError(400, "완료 상태 필터를 확인해주세요.");
        const since = optionalText(input.since, 40, "조회 시작 날짜");
        if (since && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(since)
            || !validDate(since.slice(0, 10)) || !Number.isFinite(Date.parse(since)))) throw new HomeworkError(400, "조회 시작 날짜를 확인해주세요.");

        let query = context.client.from(completions ? "homework_completions" : "student_homework")
            .select(completions ? "homework_ref,student_id" : FIELDS)
            .order(completions ? "completed_at" : "assigned_at", { ascending: false })
            .order(completions ? "homework_ref" : "id", { ascending: false });
        if (student) query = query.eq("student_id", student.id);
        if (!completions && input.pending === "true") query = query.eq("status", "pending");
        if (since) query = query.gt(completions ? "completed_at" : "assigned_at", since);
        const { data, error } = await query.range(offset, offset + PAGE_SIZE).abortSignal(AbortSignal.timeout(6000));
        failQuery(error);
        const rows: unknown = data;
        if (!Array.isArray(rows) || !rows.every(isRecord)) throw new HomeworkError(503, "숙제 목록을 확인하지 못했습니다.");
        if (student && rows.some(row => row.student_id !== student.id)) throw new HomeworkError(503, "숙제 연결 정보를 확인하지 못했습니다.");
        const truncated = rows.length > PAGE_SIZE;
        const page = rows.slice(0, PAGE_SIZE);
        const paginationCapped = truncated && offset + PAGE_SIZE > MAX_OFFSET;
        const meta = { freshMode: true, source: "native-growth", truncated, paginationCapped, countScope: "returned_page", limit: PAGE_SIZE, offset,
            nextOffset: truncated && !paginationCapped ? offset + PAGE_SIZE : null };
        if (completions) {
            if (page.some(row => typeof row.homework_ref !== "string" || !UUID.test(row.homework_ref))) throw new HomeworkError(503, "완료 목록을 확인하지 못했습니다.");
            return json({ refs: page.map(row => row.homework_ref), ...meta });
        }
        const homeworks = page.map(homeworkRow);
        return json({ homeworks, pendingCount: homeworks.filter(row => row.status === "pending").length,
            ...(since ? { newCount: homeworks.length } : {}), ...meta });
    });
}

export function createFreshHomework(req: NextRequest) {
    return respond(async () => {
        const body = await readBody(req);
        const context = await authorize(body.expected_user_id);
        if (context.role === "student") throw new HomeworkError(403, "교사만 숙제를 등록할 수 있습니다.");
        const title = optionalText(body.title, 200, "숙제 제목");
        if (!title) throw new HomeworkError(400, "숙제 제목을 입력해주세요.");
        const description = optionalText(body.description, 2000, "설명");
        const contentType = optionalText(body.content_type, 20, "자료 종류") || "text";
        if (!CONTENT_TYPES.has(contentType)) throw new HomeworkError(400, "자료 종류를 확인해주세요.");
        const contentUrl = optionalText(body.content_url, 500, "자료 주소");
        if (contentUrl) {
            let url: URL;
            try { url = new URL(contentUrl); } catch { throw new HomeworkError(400, "올바른 자료 주소를 입력해주세요."); }
            if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new HomeworkError(400, "http 또는 https 자료 주소만 사용할 수 있습니다.");
        }
        const dueDate = optionalText(body.due_date, 10, "마감일");
        if (dueDate && !validDate(dueDate)) throw new HomeworkError(400, "마감일을 YYYY-MM-DD 형식으로 입력해주세요.");
        const student = await resolveStudent(context, body, true);
        if (!student) throw new HomeworkError(400, "학생을 선택해주세요.");
        // The database trigger supplies the canonical name, actor, time and status.
        const { data, error } = await context.client.from("student_homework").insert({
            student_id: student.id, title, description, content_type: contentType, content_url: contentUrl, due_date: dueDate,
        }).select(FIELDS).abortSignal(AbortSignal.timeout(6000)).single();
        failQuery(error);
        const homework = homeworkRow(data);
        if (homework.student_id !== student.id || homework.status !== "pending") throw new HomeworkError(503, "등록된 숙제를 확인하지 못했습니다.");
        return json({ homework, freshMode: true, source: "native-growth" });
    });
}

export function updateFreshHomework(req: NextRequest, completion = false) {
    return respond(async () => {
        const body = await readBody(req);
        const context = await authorize(body.expected_user_id);
        const id = optionalId(completion ? body.ref : body.id);
        if (!id) throw new HomeworkError(400, "숙제 ID가 필요합니다.");
        const status = completion ? "completed" : body.status ?? "completed";
        if (typeof status !== "string" || !STATUSES.has(status)) throw new HomeworkError(400, "숙제 상태를 확인해주세요.");
        if (context.role === "student" && status !== "completed") throw new HomeworkError(403, "학생은 본인 숙제를 완료 처리할 수만 있습니다.");
        const student = await resolveStudent(context, body);
        let lookup = context.client.from("student_homework").select(FIELDS).eq("id", id);
        if (student) lookup = lookup.eq("student_id", student.id);
        const { data, error } = await lookup.abortSignal(AbortSignal.timeout(6000)).maybeSingle();
        failQuery(error);
        if (!data) throw new HomeworkError(403, "이 숙제에 접근할 권한이 없습니다.");
        const current = homeworkRow(data);
        if (current.id !== id || (student && current.student_id !== student.id)) throw new HomeworkError(403, "이 숙제에 접근할 권한이 없습니다.");
        const result = await context.client.rpc("growth_api_set_homework_status", { p_homework_id: id, p_status: status }).abortSignal(AbortSignal.timeout(6000));
        failQuery(result.error);
        const homework = homeworkRow(result.data);
        if (homework.id !== id || homework.student_id !== current.student_id || homework.status !== status) {
            throw new HomeworkError(503, "숙제 저장 결과를 확인하지 못했습니다. 다시 조회해주세요.");
        }
        return json({ success: true, homework, freshMode: true, source: "native-growth" });
    });
}
