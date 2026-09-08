import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { submissionWasSaved } from "../student/save-submission";
describe("fresh submission persistence", () => {
    it("recognizes successful storage", async () => expect(await submissionWasSaved(async () => ({ error: null }))).toBe(true));
    it("recognizes returned database errors", async () => expect(await submissionWasSaved(async () => ({ error: { message: "fake failure" } }))).toBe(false));
    it("recognizes network exceptions", async () => expect(await submissionWasSaved(async () => { throw new Error("offline"); })).toBe(false));
    it("checks storage before awarding XP or showing successful submission", () => {
        const source = readFileSync("src/app/dashboard/learning/problems/bank/[problemId]/page.tsx", "utf8");
        const start = source.indexOf("const saved = await submissionWasSaved");
        const guard = source.indexOf("if (!saved)", start);
        expect(start).toBeGreaterThan(0);
        expect(source.slice(guard, source.indexOf("let xpEarned", guard))).toContain("return;");
    });
    it("supports both execution and problem-bank payloads with self-only append grants", () => {
        const sql = readFileSync("supabase/fresh-start/015_code_submissions.sql", "utf8");
        for (const field of ["output", "stdout", "result", "score", "problem_id", "created_at"]) expect(sql).toContain(field);
        expect(sql).toContain("enable row level security");
        expect(sql.match(/codingssok_is_active_student_user/g)).toHaveLength(2);
        expect(sql).not.toMatch(/grant (update|delete)/i);
        expect(sql).toContain("revoke all on public.code_submissions from anon,authenticated");
        expect(sql).toContain("does not award XP");
    });
});
