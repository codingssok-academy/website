import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fresh: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/student-access-codes", () => ({ usesHashedStudentAccessCodes: mocks.fresh }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("./LegacyFeedbackPage", () => ({ default: () => null }));
import FeedbackPage from "./page";
import LegacyFeedbackPage from "./LegacyFeedbackPage";

describe("feedback writer database routing", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.redirect.mockImplementation(() => { throw new Error("REDIRECT"); });
    });
    it("keeps the old feedback entry but never mounts its legacy writer on fresh DB", () => {
        mocks.fresh.mockReturnValue(true);
        expect(() => FeedbackPage()).toThrow("REDIRECT");
        expect(mocks.redirect).toHaveBeenCalledWith("/teacher/admin/growth");
    });
    it("preserves the existing writer in legacy mode", () => {
        mocks.fresh.mockReturnValue(false);
        expect(FeedbackPage().type).toBe(LegacyFeedbackPage);
        expect(mocks.redirect).not.toHaveBeenCalled();
    });
});
