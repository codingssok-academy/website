import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrivateCourseMaterial } from "../student/PrivateCourseMaterial";
afterEach(() => vi.unstubAllGlobals());
describe("private material mode selection", () => {
    it("does not fall back to a public viewer on access errors", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "로그인이 필요합니다." }) }));
        render(<PrivateCourseMaterial courseId="fake" unitId="one" legacy={<p>public legacy viewer</p>} />);
        await screen.findByRole("alert"); expect(screen.queryByText("public legacy viewer")).toBeNull();
    });
    it("uses same-site PDF endpoint, not an external viewer", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ mode: "private", material: { message: "Fake shared lesson", name: "fake.pdf", mime: "application/pdf", hasFile: true } }) }));
        render(<PrivateCourseMaterial courseId="fake" unitId="one" legacy={<p>public legacy viewer</p>} />);
        await waitFor(() => expect(screen.getByTitle("수업 PDF 자료").getAttribute("src")).toBe("/api/growth-v2/course-materials?course=fake&unit=one&file=1"));
        expect(screen.queryByText("public legacy viewer")).toBeNull();
    });
});
