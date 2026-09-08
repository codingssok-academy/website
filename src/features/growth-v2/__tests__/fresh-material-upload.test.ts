import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const m = vi.hoisted(() => ({ user: { id: "fake-admin" } as { id: string } | null, staff: true, upload: vi.fn(), remove: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/student-access-codes", () => ({ usesHashedStudentAccessCodes: () => true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: m.user }, error: null }) }, rpc: async () => ({ data: m.staff, error: null }), from: () => ({ upsert: m.upsert }), storage: { from: () => ({ upload: m.upload, remove: m.remove }) } }) }));
import { POST } from "@/app/api/growth-v2/course-materials/route";
function request(file?: File) {
    const form = new FormData(); form.set("course", "fake-course"); form.set("unit", "fake-unit"); form.set("message", "Fake shared lesson only");
    if (file) form.set("file", file);
    const req = new NextRequest("http://localhost/api/growth-v2/course-materials", { method: "POST" });
    vi.spyOn(req, "formData").mockResolvedValue(form);
    return req;
}
const pdf = () => new File(["%PDF-fake-test-bytes-only"], "fake.pdf", { type: "application/pdf" });
describe("material upload failure handling (mock Storage, not live)", () => {
    beforeEach(() => {
        vi.clearAllMocks(); m.user = { id: "fake-admin" }; m.staff = true;
        m.upload.mockResolvedValue({ error: null }); m.remove.mockResolvedValue({ error: null }); m.upsert.mockResolvedValue({ error: null });
    });
    it("stores a private randomized path with the authenticated uploader", async () => {
        expect((await POST(request(pdf()))).status).toBe(200);
        const path = m.upload.mock.calls[0][0]; expect(path).toMatch(/^fake-admin\/[0-9a-f-]+\.pdf$/);
        expect(m.upsert.mock.calls[0][0]).toMatchObject({ storage_path: path, uploaded_by: "fake-admin", original_name: "fake.pdf" });
        expect(m.remove).not.toHaveBeenCalled();
    });
    it("rejects an explicitly chosen empty file instead of reporting success", async () => {
        expect((await POST(request(new File([], "empty.pdf")))).status).toBe(400); expect(m.upload).not.toHaveBeenCalled(); expect(m.upsert).not.toHaveBeenCalled();
    });
    it("allows message-only edits without overwriting the attachment fields", async () => {
        expect((await POST(request())).status).toBe(200); expect(m.upsert.mock.calls[0][0]).not.toHaveProperty("storage_path"); expect(m.upload).not.toHaveBeenCalled();
    });
    it("stops when storage rejects upload", async () => {
        m.upload.mockResolvedValue({ error: { message: "fake failure" } }); expect((await POST(request(pdf()))).status).toBe(503); expect(m.upsert).not.toHaveBeenCalled();
    });
    it("handles a thrown upload error", async () => {
        m.upload.mockRejectedValue(new Error("offline")); expect((await POST(request(pdf()))).status).toBe(503); expect(m.upsert).not.toHaveBeenCalled();
    });
    it("cleans up only this newly uploaded file if metadata save fails", async () => {
        m.upsert.mockRejectedValue(new Error("offline")); expect((await POST(request(pdf()))).status).toBe(503); expect(m.remove).toHaveBeenCalledWith([m.upload.mock.calls[0][0]]);
    });
    it("does not report success even if cleanup also fails", async () => {
        m.upsert.mockResolvedValue({ error: true }); m.remove.mockRejectedValue(new Error("offline")); expect((await POST(request(pdf()))).status).toBe(503);
    });
    it("blocks uploads after logout without touching storage", async () => {
        m.user = null; expect((await POST(request(pdf()))).status).toBe(401); expect(m.upload).not.toHaveBeenCalled();
    });
});
