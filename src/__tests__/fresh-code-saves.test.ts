import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const sql = readFileSync("supabase/fresh-start/013_student_code_saves.sql", "utf8");
describe("fresh private code save SQL", () => {
    it("requires ownership for reads and writes", () => {
        expect(sql).toContain("enable row level security");
        expect(sql.match(/codingssok_is_active_student_user\(user_id\)/g)).toHaveLength(4);
        expect(sql).toContain("revoke all on public.student_code_saves from anon, authenticated");
    });
    it("supports bounded empty drafts and owner/context upserts", () => {
        expect(sql).toContain("unique (user_id, context_key)");
        expect(sql).toContain("code text not null default ''");
        expect(sql).toContain("octet_length(code) <= 1048576");
        expect(sql).toContain("grant update (user_id, context_key, code, language, run_count, last_run_result)");
    });
});
