import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/fresh-start/019_parent_code_display.sql", "utf8");
describe("parent display SQL static security contract (not a live SQL test)", () => {
    it("encrypts only parent codes and retains password hashing", () => {
        expect(sql).toContain("if p_purpose = 'parent_access' then");
        expect(sql).toContain("extensions.crypt(p_code, extensions.gen_salt('bf', 10))");
        expect(sql).toContain("extensions.pgp_sym_encrypt(p_code, v_key, 'cipher-algo=aes256')");
        expect(sql).toContain("extensions.gen_random_bytes(32)");
        expect(sql).toContain("p_code is null");
    });
    it("hides stored keys and ciphertext from client and service table access", () => {
        expect(sql).toContain("from public, anon, authenticated, service_role");
        expect(sql.match(/enable row level security/g)).toHaveLength(2);
        expect(sql).toContain("set search_path = ''");
        expect(sql).toContain("auth.role() is distinct from 'service_role'");
    });
    it("requires an approved administrator and excludes stale or deactivated codes", () => {
        expect(sql).toContain("p.role = 'admin' and p.approval_status = 'approved'");
        expect(sql).toContain("c.secret_hash = d.credential_hash");
        expect(sql).toContain("s.status = 'active'");
        expect(sql).toContain("on delete cascade");
        expect(sql).not.toContain("update public.students");
        expect(sql).not.toContain("alter table public.students");
    });
});
