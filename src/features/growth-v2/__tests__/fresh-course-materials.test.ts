import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
import { materialFileType, validMaterialId } from "../student/course-material";
const m = vi.hoisted(() => ({ mode: true, user: { id: "fake-teacher" } as { id: string } | null, rpc: vi.fn(), from: vi.fn(), read: vi.fn(), download: vi.fn() }));
vi.mock("@/lib/student-access-codes", () => ({ usesHashedStudentAccessCodes: () => m.mode }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: m.user }, error: null }) }, rpc: m.rpc, from: m.from, storage: { from: () => ({ download: m.download }) } }) }));
import { GET, POST } from "@/app/api/growth-v2/course-materials/route";
const get = (suffix = "") => GET(new NextRequest(`http://localhost/api/growth-v2/course-materials?course=fake&unit=one${suffix}`));
describe("private course materials", () => {
    beforeEach(() => {
        vi.clearAllMocks(); m.mode = true; m.user = { id: "fake-teacher" }; m.rpc.mockResolvedValue({ data: false, error: null });
        m.read.mockResolvedValue({ data: null, error: null });
        const q = { eq: vi.fn(), maybeSingle: m.read }; q.eq.mockReturnValue(q); m.from.mockReturnValue({ select: () => q });
    });
    it("keeps legacy mode separate", async () => { m.mode = false; expect(await (await get()).json()).toEqual({ mode: "legacy" }); expect(m.from).not.toHaveBeenCalled(); });
    it("rejects anonymous metadata and file requests", async () => { m.user = null; expect((await get()).status).toBe(401); expect((await get("&file=1")).status).toBe(401); });
    it("rejects student uploads before parsing files", async () => { expect((await POST(new NextRequest("http://localhost", { method: "POST" }))).status).toBe(403); });
    it("does not return file bytes if RLS hides metadata", async () => { expect((await get("&file=1")).status).toBe(404); expect(m.download).not.toHaveBeenCalled(); });
    it("does not leak internal storage paths", async () => {
        m.read.mockResolvedValue({ data: { teacher_message: "Fake lesson", storage_path: "private/path.pdf", original_name: "fake.pdf", mime_type: "application/pdf" }, error: null });
        const response = await get(); expect(await response.text()).not.toContain("private/path.pdf"); expect(response.headers.get("cache-control")).toBe("no-store");
    });
    it("streams authorized PDF with no-cache and sandbox headers", async () => {
        m.read.mockResolvedValue({ data: { storage_path: "private/fake.pdf", original_name: "fake.pdf", mime_type: "application/pdf" }, error: null });
        m.download.mockResolvedValue({ data: { arrayBuffer: async () => new TextEncoder().encode("%PDF-fake").buffer }, error: null });
        const response = await get("&file=1"); expect(response.status).toBe(200); expect(response.headers.get("content-disposition")).toContain("inline"); expect(response.headers.get("content-security-policy")).toContain("sandbox");
    });
    it("restricts names, file types and sizes", () => {
        expect(materialFileType("fake.pdf", 10)?.mime).toBe("application/pdf");
        for (const [name, size] of [["fake.html", 10], ["../fake.pdf", 10], ["big.pdf", 10485761], ["empty.pdf", 0]] as const) expect(materialFileType(name, size)).toBeNull();
        expect(validMaterialId("../escape")).toBe(false);
    });
    it("creates only a private bucket and limits storage access", () => {
        const sql = readFileSync("supabase/fresh-start/016_private_course_materials.sql", "utf8");
        expect(sql).toContain("'growth-course-materials',false,10485760");
        expect(sql).toContain("m.storage_path=name"); expect(sql).toContain("enable row level security");
        const ui = readFileSync("src/features/growth-v2/student/PrivateCourseMaterial.tsx", "utf8");
        expect(ui).not.toMatch(/view.officeapps|docs.google|getPublicUrl/);
    });
});
