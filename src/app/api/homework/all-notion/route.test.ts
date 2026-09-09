import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));

function mockSession(role: string | null, signedIn = true) {
    const maybeSingle = vi.fn().mockResolvedValue({ data: role ? { role } : null });
    const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }));
    mocks.createClient.mockResolvedValue({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: signedIn ? { id: "fake-teacher" } : null } }) },
        from,
    });
    return from;
}

describe("all-notion fresh cutover guard", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.resetModules();
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        vi.stubEnv("NOTION_API_KEY", "fake-notion-key");
        vi.stubEnv("NOTION_FEEDBACK_DB_ID", "fake-notion-database");
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected external request")));
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it.each(["teacher", "admin"])("%s receives website guidance without Notion even when old keys exist", async role => {
        const from = mockSession(role);
        const { GET } = await import("./route");
        const response = await GET();

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            homeworks: [], source: "website", feedbackPath: "/teacher/admin/growth",
        });
        expect(response.headers.get("Cache-Control")).toContain("no-store");
        expect(from).toHaveBeenCalledTimes(1);
        expect(from).toHaveBeenCalledWith("profiles");
        expect(fetch).not.toHaveBeenCalled();
    });

    it("still rejects anonymous requests before returning fresh guidance", async () => {
        const from = mockSession(null, false);
        const { GET } = await import("./route");
        expect((await GET()).status).toBe(401);
        expect(from).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });

    it.each(["student", null])("still rejects an unauthorized %s profile", async role => {
        mockSession(role);
        const { GET } = await import("./route");
        expect((await GET()).status).toBe(403);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("preserves the configured legacy Notion request using only a mocked response", async () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy");
        mockSession("teacher");
        vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ results: [] }), { status: 200 }));
        const { GET } = await import("./route");
        const response = await GET();
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ homeworks: [] });
        expect(fetch).toHaveBeenCalledExactlyOnceWith(
            "https://api.notion.com/v1/databases/fake-notion-database/query",
            expect.objectContaining({ method: "POST", cache: "no-store" }),
        );
    });
});
