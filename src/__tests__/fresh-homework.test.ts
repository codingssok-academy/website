import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/fresh-start/018_homework.sql", "utf8");
const verification = readFileSync("supabase/fresh-start/verify_018_homework.sql", "utf8");

describe("fresh website homework migration", () => {
    it("uses canonical student IDs and an ID-bound current completion receipt", () => {
        expect(sql).toContain("student_id uuid not null references public.students(id)");
        expect(sql).toContain("homework_ref uuid primary key");
        expect(sql).toContain("foreign key (homework_ref, student_id)");
        expect(sql).toContain("references public.student_homework(id, student_id)");
        for (const field of ["student_name", "title", "description", "content_type", "content_url", "due_date", "assigned_by", "assigned_at", "completed_at", "updated_at"]) {
            expect(sql).toMatch(new RegExp(`\\b${field}\\s+(text|date|uuid|timestamptz)`));
        }
    });

    it("requires approved roles, active students, and the assigned teacher relationship", () => {
        expect(sql).toContain("public.codingssok_is_teacher_or_admin()");
        expect(sql).toContain("public.codingssok_can_manage_student(s.id)");
        expect(sql).toContain("s.status = 'active'");
        expect(sql).toContain("public.codingssok_current_role() = 'student' and s.auth_user_id = auth.uid()");
        expect(sql).not.toContain("public.codingssok_can_read_student(");
        expect(sql).not.toMatch(/using\s*\(true\)/i);
    });

    it("derives names, authors, initial status and timestamps instead of accepting caller metadata", () => {
        expect(sql).toContain("new.student_name := v_student_name");
        expect(sql).toContain("new.assigned_by := auth.uid()");
        expect(sql).toContain("new.assigned_at := now()");
        expect(sql).toContain("new.status := 'pending'");
        expect(sql).toContain("new.completed_at := null");
        const insertGrant = sql.match(/grant insert \(([^)]+)\)\s+on public\.student_homework to authenticated/)?.[1];
        expect(insertGrant?.split(",").map(value => value.trim())).toEqual([
            "student_id", "title", "description", "content_type", "content_url", "due_date",
        ]);
    });

    it("gives authenticated users no direct update, delete, or receipt write grants", () => {
        expect(sql).toContain("revoke all on public.student_homework from public, anon, authenticated");
        expect(sql).toContain("revoke all on public.homework_completions from public, anon, authenticated");
        expect(sql.match(/enable row level security/g)).toHaveLength(2);
        const grants = sql.match(/grant\b[^;]+;/gi) ?? [];
        const authenticated = grants.filter(grant => /to authenticated/i.test(grant));
        expect(authenticated).toHaveLength(5);
        expect(authenticated.some(grant => /grant\s+(update|delete|all)/i.test(grant))).toBe(false);
        expect(authenticated.some(grant => /grant\s+insert[\s\S]*homework_completions/i.test(grant))).toBe(false);
    });

    it("uses restricted definer functions with an explicit search path", () => {
        expect(sql.match(/security definer set search_path = ''/g)).toHaveLength(3);
        expect(sql).toContain("revoke all on function private.prepare_website_homework() from public, anon, authenticated");
        expect(sql).toContain("revoke all on function public.growth_api_set_homework_status(uuid, text) from public, anon, authenticated");
        expect(sql).toContain("grant execute on function public.growth_api_set_homework_status(uuid, text) to authenticated");
    });

    it("serializes authorized status transitions and returns the actual persisted row", () => {
        expect(sql).toContain("and public.codingssok_can_read_homework_student(h.student_id)\n    for update");
        expect(sql).toContain("if not v_is_manager and p_status <> 'completed' then");
        expect(sql).toContain("p_status is null or p_status not in ('pending', 'completed', 'overdue')");
        expect(sql).toContain("returning h.* into v_homework");
        expect(sql).toContain("returns jsonb");
        expect(sql).toContain("if not found then\n        -- Do not distinguish a missing record");
        expect(sql).toContain("using errcode = '42501'");
    });

    it("preserves repeated completion metadata and removes the current receipt on reopen", () => {
        const duplicateReturn = sql.indexOf("if v_homework.status = p_status then");
        expect(duplicateReturn).toBeGreaterThan(sql.indexOf("if not v_is_manager"));
        expect(duplicateReturn).toBeLessThan(sql.indexOf("update public.student_homework h"));
        expect(sql).toContain("v_homework.student_name, v_actor_id, v_completed_at");
        expect(sql).toContain("on conflict (homework_ref) do update");
        expect(sql).toContain("delete from public.homework_completions where homework_ref = v_homework.id");
        expect(sql).toContain("(status <> 'completed' and completed_at is null)");
    });

    it("adds bounded schema only and leaves existing migrations and real data alone", () => {
        expect(sql).toContain("char_length(btrim(title)) between 1 and 200");
        expect(sql).toContain("char_length(description) <= 2000");
        expect(sql).toContain("content_type in ('text', 'link', 'video', 'file', 'quiz', 'code')");
        expect(sql).toContain("content_url ~* '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$'");
        expect(sql).not.toMatch(/insert\s+into\s+(auth\.users|public\.students|public\.profiles)/i);
        expect(sql).not.toMatch(/drop\s+(table|schema)/i);
        expect(sql.trimEnd().endsWith("commit;")).toBe(true);
    });
});

describe("fresh homework fake rollback verification contract", () => {
    it("uses generated IDs and fake accounts and always ends with rollback", () => {
        expect(verification).toContain("extensions.gen_random_uuid()");
        expect(verification).toContain("'homework-verify-' || id || '@invalid.local'");
        expect(verification).toContain("'Fake Homework Student'");
        expect(verification).not.toMatch(/\bcommit\s*;/i);
        expect(verification.trimEnd().endsWith("rollback;")).toBe(true);
        expect(verification.indexOf("select 'PASS:")).toBeLessThan(verification.lastIndexOf("rollback;"));
    });

    it("covers ownership, role, approval, status and assignment denial cases", () => {
        for (const message of [
            "Same-name students were not isolated", "Cross-student completion allowed",
            "Unauthorized homework or receipt read allowed", "Unapproved student read allowed",
            "Unapproved student completion allowed", "Deactivated student read allowed",
            "Deactivated student completion allowed", "Inactive teacher assignment write allowed",
            "Unassigned teacher insert allowed", "Anonymous RPC allowed", "Missing homework was reported as success",
        ]) expect(verification).toContain(message);
        expect(verification).toContain("array['student_b','parent','other_teacher','pending_teacher']");
    });

    it("covers tampering, exact idempotency, reopening and recompletion", () => {
        for (const message of [
            "Caller-supplied status allowed", "Caller-supplied author or name allowed",
            "Direct status update allowed", "Direct homework delete allowed", "Direct completion receipt insert allowed",
            "Direct receipt update allowed", "Direct receipt delete allowed", "Student pending status allowed",
            "Student overdue status allowed", "Duplicate completion changed the row or receipt",
            "Repeated teacher completion overwrote original actor", "Reopen left a stale completion receipt",
            "Recompletion did not produce exactly one receipt", "Administrator completion failed",
        ]) expect(verification).toContain(message);
    });
});
