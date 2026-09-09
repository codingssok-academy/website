import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createClient: vi.fn(),
    createAdminClient: vi.fn(),
    deliverNotification: vi.fn(),
    sendPush: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/parent-notifications", () => ({ deliverParentFeedbackNotification: mocks.deliverNotification }));
vi.mock("@/lib/web-push", () => ({ sendPushToStudent: mocks.sendPush }));

import { POST } from "./route";

const input = {
    studentId: "11111111-1111-4111-8111-111111111111",
    content: "가짜 학생의 테스트 피드백입니다.",
    notifyParent: false,
    deliveryChannel: "portal",
};

function request(body: unknown = input) {
    return new NextRequest("http://localhost/api/teacher/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
}

function mockSession(role: string | null, signedIn = true, userError: unknown = null) {
    const maybeSingle = vi.fn().mockResolvedValue({ data: role ? { role, name: "가짜 교사" } : null });
    const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }));
    mocks.createClient.mockResolvedValue({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: signedIn ? { id: "fake-teacher" } : null }, error: userError }) },
        from,
    });
    return from;
}

function expectNoLegacySideEffects() {
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
    expect(mocks.deliverNotification).not.toHaveBeenCalled();
    expect(mocks.sendPush).not.toHaveBeenCalled();
}

describe("teacher feedback fresh cutover guard", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "hashed");
        mocks.createAdminClient.mockImplementation(() => { throw new Error("Unexpected legacy DB access"); });
    });
    afterEach(() => vi.unstubAllEnvs());

    it.each(["teacher", "admin"])("%s gets growth guidance instead of any legacy table write", async role => {
        const from = mockSession(role);
        const response = await POST(request());
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
            success: false, source: "website", feedbackPath: "/teacher/admin/growth",
        });
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(from).toHaveBeenCalledTimes(1);
        expect(from).toHaveBeenCalledWith("profiles");
        expectNoLegacySideEffects();
    });

    it("still rejects anonymous requests", async () => {
        const from = mockSession(null, false);
        expect((await POST(request())).status).toBe(401);
        expect(from).not.toHaveBeenCalled();
        expectNoLegacySideEffects();
    });

    it("still rejects failed authentication", async () => {
        const from = mockSession("teacher", true, { message: "Fake authentication error" });
        expect((await POST(request())).status).toBe(401);
        expect(from).not.toHaveBeenCalled();
        expectNoLegacySideEffects();
    });

    it.each(["student", null])("still rejects an unauthorized %s profile", async role => {
        mockSession(role);
        expect((await POST(request())).status).toBe(403);
        expectNoLegacySideEffects();
    });

    it("preserves invalid-input rejection without writing any legacy data", async () => {
        mockSession("teacher");
        expect((await POST(request({}))).status).toBe(400);
        expectNoLegacySideEffects();
    });

    it("preserves the legacy portal write using only a mocked database", async () => {
        vi.stubEnv("SUPABASE_ACCESS_CODE_MODE", "legacy");
        mockSession("teacher");
        const feedback = { id: "fake-feedback", content: input.content };
        const single = vi.fn().mockResolvedValue({ data: feedback, error: null });
        const insert = vi.fn(() => ({ select: () => ({ single }) }));
        const from = vi.fn(() => ({ insert }));
        mocks.createAdminClient.mockReturnValue({ from });

        const response = await POST(request());
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ success: true, feedback });
        expect(from).toHaveBeenCalledExactlyOnceWith("teacher_feedback");
        expect(insert).toHaveBeenCalledWith(expect.objectContaining({ student_id: input.studentId, content: input.content }));
        expect(mocks.deliverNotification).not.toHaveBeenCalled();
        expect(mocks.sendPush).not.toHaveBeenCalled();
    });
});
