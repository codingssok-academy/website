import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ admin: vi.fn(), user: vi.fn(), fetch: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.user }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
import { GET } from "./route";
import { GET as oldProxy } from "../../proxy-pdf/route";
import { createParentSessionToken, PARENT_SESSION_COOKIE } from "@/lib/parent-session";
import { fakeNotionPage, fakeNotionPageId, fakeNotionStudent as student, fakeOtherStudentId,
    fakeNotionConnection as connection, fakeNotionList as list, fakeNotionTextBlock as block } from "@/features/growth-v2/__tests__/helpers/fresh-notion-fixtures";

const fileId = "44444444-4444-4444-8444-444444444444";
const fileUrl = "https://s3.us-west-2.amazonaws.com/secure.notion-static.com/fake/file.pdf?fake-signature=unit-only";
const row = { ...student, status: "active", auth_user_id: null, school: null, grade: null, class: null, updated_at: "2026-09-01T00:00:00Z" };
const pdf = new TextEncoder().encode("%PDF-1.7\n% Fake test bytes only\n%%EOF");
function setStudents(rows: unknown[]) {
    const builder = {
        select: vi.fn(), in: vi.fn(), eq: vi.fn(),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
    };
    for (const method of [builder.select, builder.in, builder.eq]) method.mockReturnValue(builder);
    mocks.admin.mockReturnValue({ from: vi.fn(() => builder) });
}
function token() { return createParentSessionToken({ studentId: student.id, studentNames: [student.name], studentVersions: { [student.id]: row.updated_at } }); }
function request(changes: Record<string, string> = {}, cookie = token(), headers: Record<string, string> = {}) {
    return GET(new NextRequest("https://preview.invalid/api/parent/feedback-pdf?" + new URLSearchParams({
        name: student.name, pageId: fakeNotionPageId, blockId: fileId, ...changes,
    }), { headers: { cookie: PARENT_SESSION_COOKIE + "=" + cookie, ...headers } }));
}
function reply(value: unknown) { mocks.fetch.mockResolvedValueOnce(Response.json(value)); }
function authorizedFile(page = fakeNotionPage(), overrides: Record<string, unknown> = {}) {
    reply(page);
    reply(list([block("heading_2", "학부모 공개 첨부"), {
        object: "block", id: fileId, type: "pdf", pdf: { type: "file", file: { url: fileUrl } }, ...overrides,
    }]));
    reply(page);
}
function expectPrivate(response: Response) {
    expect(response.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
    expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
}

describe("authenticated parent PDF delivery", () => {
    beforeEach(() => {
        vi.resetAllMocks(); vi.stubGlobal("fetch", mocks.fetch);
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        vi.stubEnv("PARENT_SESSION_SECRET", "fake-unit-pdf-session-secret");
        vi.stubEnv("GROWTH_NOTION_API_KEY", connection.apiKey); vi.stubEnv("GROWTH_NOTION_FEEDBACK_DB_ID", connection.databaseId);
        setStudents([row]);
        mocks.user.mockResolvedValue({ auth: { getUser: vi.fn(async () => ({ data: { user: null } })) } });
        mocks.limit.mockResolvedValue({ success: true });
    });
    afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

    it("closes the old URL-only proxy without fetching anything", async () => {
        const response = await oldProxy(); expect(response.status).toBe(410); expectPrivate(response);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
    it.each(["", "forged.invalid"])("requires a valid session: %s", async cookie => {
        const response = await request({}, cookie); expect(response.status).toBe(403); expectPrivate(response);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
    it("ignores client-supplied file URLs by rejecting the request", async () => {
        expect((await request({ url: "https://127.0.0.1/private.pdf" })).status).toBe(400);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
    it("rejects malformed IDs and another child's name before Notion", async () => {
        expect((await request({ pageId: "../private" })).status).toBe(400);
        expect((await request({ name: "다른가짜학생" })).status).toBe(403);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
    it.each([
        { rows: [] }, { rows: [{ ...row, status: "deactivated" }] }, { rows: [{ ...row, id: fakeOtherStudentId }] },
    ])("rejects a deleted/inactive/unlinked namesake", async ({ rows }) => {
        setStudents(rows); expect((await request()).status).toBe(403); expect(mocks.fetch).not.toHaveBeenCalled();
    });
    it("rejects another child's Notion page before fetching its blocks or file", async () => {
        const page = fakeNotionPage();
        reply(fakeNotionPage({ properties: { ...page.properties, "학생 ID": { type: "rich_text", rich_text: [{ plain_text: fakeOtherStudentId }] } } }));
        expect((await request()).status).toBe(404); expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });
    it("rejects an unpublished page before fetching the PDF", async () => {
        const page = fakeNotionPage();
        reply(fakeNotionPage({ properties: { ...page.properties, "학부모 공개": { type: "checkbox", checkbox: false } } }));
        expect((await request()).status).toBe(404); expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });
    it("does not fetch a different block ID from an authorized page", async () => {
        authorizedFile(); expect((await request({ blockId: fakeOtherStudentId })).status).toBe(404);
        expect(mocks.fetch).toHaveBeenCalledTimes(3);
    });
    it("returns PDF bytes only after rechecking page publication and active student", async () => {
        authorizedFile(); mocks.fetch.mockResolvedValueOnce(new Response(pdf, { headers: { "content-type": "application/pdf" } }));
        authorizedFile(); const response = await request();
        expect(response.status).toBe(200); expectPrivate(response);
        expect(response.headers.get("content-type")).toBe("application/pdf");
        expect(response.headers.get("content-disposition")).toBe('inline; filename="feedback.pdf"');
        expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
        expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(Array.from(pdf));
        expect(mocks.fetch).toHaveBeenCalledTimes(7);
        expect(mocks.fetch.mock.calls[3][0]).toBe(fileUrl);
        expect(mocks.fetch.mock.calls[3][1].headers).not.toHaveProperty("Authorization");
        expect(JSON.stringify([...response.headers])).not.toContain("fake-signature");
    });
    it("does not release buffered bytes after publication is revoked", async () => {
        authorizedFile(); mocks.fetch.mockResolvedValueOnce(new Response(pdf, { headers: { "content-type": "application/pdf" } }));
        const page = fakeNotionPage();
        reply(fakeNotionPage({ properties: { ...page.properties, "학부모 공개": { type: "checkbox", checkbox: false } } }));
        const response = await request(); expect(response.status).toBe(409); expectPrivate(response);
        expect(await response.text()).not.toContain("%PDF");
    });

    it("does not release bytes after the student is deactivated during download", async () => {
        const changingRow = { ...row };
        setStudents([changingRow]);
        authorizedFile();
        mocks.fetch.mockImplementationOnce(async () => {
            changingRow.status = "deactivated";
            return new Response(pdf, { headers: { "content-type": "application/pdf" } });
        });
        authorizedFile(); const response = await request();
        expect(response.status).toBe(409); expectPrivate(response);
        expect(await response.text()).not.toContain("%PDF");
    });

    it("does not deliver the old file after the public attachment is replaced", async () => {
        authorizedFile(); mocks.fetch.mockResolvedValueOnce(new Response(pdf, { headers: { "content-type": "application/pdf" } }));
        authorizedFile(fakeNotionPage(), { pdf: { type: "file", file: { url: fileUrl.replace("/file.pdf", "/replacement.pdf") } } });
        expect((await request()).status).toBe(409);
    });

    it("keeps unconfigured and legacy requests from fetching anything", async () => {
        vi.stubEnv("GROWTH_NOTION_API_KEY", ""); expect((await request()).status).toBe(503);
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy"); expect((await request()).status).toBe(404);
        expect((await oldProxy()).status).toBe(410); expect(mocks.fetch).not.toHaveBeenCalled();
    });
    it("rejects an external host even when attached in the public section", async () => {
        authorizedFile(fakeNotionPage(), { pdf: { type: "external", external: { url: "https://evilamazonaws.com/file.pdf" } } });
        expect((await request()).status).toBe(422); expect(mocks.fetch).toHaveBeenCalledTimes(3);
    });
    it("rejects HTML and suppresses upstream error details", async () => {
        authorizedFile(); mocks.fetch.mockResolvedValueOnce(new Response("<html>private upstream text</html>", { headers: { "content-type": "text/html" } }));
        const response = await request(); expect(response.status).toBe(415); expectPrivate(response);
        expect(await response.text()).not.toContain("private upstream text");
    });
    it("does not fetch after rate limiting or cross-site embedding", async () => {
        expect((await request({}, token(), { "sec-fetch-site": "cross-site" })).status).toBe(403);
        mocks.limit.mockResolvedValue({ success: false }); expect((await request()).status).toBe(429);
        expect(mocks.fetch).not.toHaveBeenCalled();
    });
});
