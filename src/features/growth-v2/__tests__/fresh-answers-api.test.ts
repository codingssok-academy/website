import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
const m = vi.hoisted(() => ({ user: { id: "fake-a" } as { id: string } | null, upsert: vi.fn(), from: vi.fn(), admin: vi.fn(), order: vi.fn(), eq: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: m.user } }) }, from: m.from }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: m.admin }));
vi.mock("@/lib/student-access-codes", () => ({ usesHashedStudentAccessCodes: () => true }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ success: true }) }));
import { GET, POST } from "@/app/api/answers/route";
const request = (body: unknown) => new NextRequest("http://localhost/api/answers", { method: "POST", body: JSON.stringify(body) });
describe("fresh private answers", () => {
    beforeEach(() => {
        vi.clearAllMocks(); m.user = { id: "fake-a" };
        m.upsert.mockResolvedValue({ error: null }); m.order.mockResolvedValue({ data: [], error: null });
        const query = { eq: m.eq, order: m.order }; m.eq.mockReturnValue(query);
        m.from.mockReturnValue({ select: () => query, upsert: m.upsert });
    });
    it("uses the session client, ignores forged owner and preserves an empty answer", async () => {
        const response = await POST(request({ page_path: "/fake", user_id: "fake-b", answers: [{ field_index: 0, answer_text: "" }] }));
        expect(response.status).toBe(200);
        expect(m.admin).not.toHaveBeenCalled();
        expect(m.upsert.mock.calls[0][0][0]).toMatchObject({ user_id: "fake-a", answer_text: "" });
    });
    it("blocks a delayed save after switching accounts", async () => {
        expect((await POST(request({ expected_user_id: "fake-b", page_path: "/fake", answers: [] }))).status).toBe(409);
        expect(m.from).not.toHaveBeenCalled();
    });
    it.each([null, { page_path: "/fake", answers: [null] }, { page_path: "/fake", answers: [{ field_index: 0, answer_text: "x".repeat(10001) }] }, { page_path: "/fake", answers: [{ field_index: 0, answer_text: "a" }, { field_index: 0, answer_text: "b" }] }])("rejects malformed input without partial storage", async body => {
        expect((await POST(request(body))).status).toBe(400); expect(m.upsert).not.toHaveBeenCalled();
    });
    it("requires authentication", async () => {
        m.user = null; expect((await POST(request({}))).status).toBe(401);
    });
    it("reads only the logged-in student's answers without caching", async () => {
        const response = await GET(new NextRequest("http://localhost/api/answers?page_path=/fake"));
        expect(m.eq).toHaveBeenCalledWith("user_id", "fake-a"); expect(response.headers.get("cache-control")).toBe("no-store");
    });
    it("does not expose database errors", async () => {
        m.upsert.mockResolvedValue({ error: { message: "private database detail" } });
        const response = await POST(request({ page_path: "/fake", answers: [{ field_index: 0, answer_text: "ok" }] }));
        expect(response.status).toBe(500); expect(await response.text()).not.toContain("private database detail");
    });
    it("defines RLS, bounded fields and no public grants in the new migration", () => {
        const sql = readFileSync("supabase/fresh-start/014_student_answers.sql", "utf8");
        expect(sql).toContain("enable row level security"); expect(sql.match(/codingssok_is_active_student_user/g)).toHaveLength(4);
        expect(sql).toContain("unique(user_id, page_path, field_index)"); expect(sql).toContain("char_length(answer_text) <= 10000");
        expect(sql).toContain("revoke all on public.student_answers from anon, authenticated");
    });
});
