import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StudentAccountsPage from "./page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const student = { id: "fake-student", name: "가짜학생", source: "student", status: "active", school: "가짜초", grade: "2", className: "공통", accountLinked: false, canDeleteAccount: true, deleteIncludesParent: true, canChangeStatus: true };
describe("linked student and parent withdrawal confirmation", () => {
    it.each([true, false])("only sends the selected student after explicit confirmation (%s)", async confirm => {
        const fetch = vi.fn().mockResolvedValueOnce(Response.json({ success: true, students: [student] }))
            .mockResolvedValue(Response.json({ success: true, students: [] }));
        vi.stubGlobal("fetch", fetch);
        vi.spyOn(window, "scrollTo").mockImplementation(() => {});
        render(<StudentAccountsPage />);
        fireEvent.click(await screen.findByRole("button", { name: "학생 삭제" }));
        const panel = screen.getByRole("alert", { name: "학생 삭제 확인" });
        expect(panel).toHaveTextContent("학부모 포털 접근을 함께 중단");
        expect(fetch).toHaveBeenCalledTimes(1);
        fireEvent.click(within(panel).getByRole("button", { name: confirm ? "삭제 확인" : "취소" }));
        if (!confirm) { expect(fetch).toHaveBeenCalledTimes(1); return; }
        await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
        expect(fetch.mock.calls[1][1].method).toBe("DELETE");
        expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ studentId: student.id });
        await screen.findByText(/학생과 학부모 포털 접근을 해제했습니다/);
        expect(screen.queryByRole("alert", { name: "학생 삭제 확인" })).toBeNull();
    });
});
