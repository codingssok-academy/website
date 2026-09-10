import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./context", () => ({ useAdmin: () => ({ loading: false }) }));

import ParentCodeAdminPage from "./page";

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const fakeRow = {
    id: "fake-student-id", studentId: "fake-student-id", name: "가짜학생", code: "12345",
    codeIssued: true, source: "database", school: "가짜학교", grade: "2", className: "가짜반",
    linked: false, feedbackRows: 0, issuedAt: null,
};
const response = (data: Record<string, unknown>) => ({ ok: true, json: async () => ({ success: true, secureMode: true, canMutate: true, ...data }) });

describe("parent code display and copyable guide", () => {
    it.each(["new", "restore", "cancel"])("waits for an explicit re-registration choice (%s)", async mode => {
        const fetch = vi.fn().mockResolvedValueOnce(response({ rows: [] }))
            .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ success: false, code: "REGISTRATION_CHOICE_REQUIRED", archivedStudents: [{ id: "fake-archived-id", name: "가짜학생", school: "가짜초", grade: "2", updated_at: "2026-09-01T00:00:00Z" }] }) })
            .mockResolvedValue(response({ rows: [fakeRow] }));
        vi.stubGlobal("fetch", fetch);
        render(<ParentCodeAdminPage />);
        await waitFor(() => expect(screen.getByRole("button", { name: "코드 발급" })).toBeEnabled());
        fireEvent.change(screen.getByPlaceholderText("학생 이름"), { target: { value: "가짜학생" } });
        fireEvent.click(screen.getByRole("button", { name: "코드 발급" }));
        const panel = await screen.findByRole("alert", { name: "재등록 방식 선택" });
        expect(fetch).toHaveBeenCalledTimes(2);
        if (mode === "cancel") {
            fireEvent.click(within(panel).getByRole("button", { name: "취소" }));
            expect(fetch).toHaveBeenCalledTimes(2);
            return;
        }
        fireEvent.click(within(panel).getByRole("button", { name: mode === "new" ? "새 학습 기록으로 시작" : "이 학생의 이전 기록 복원" }));
        await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
        expect(JSON.parse(fetch.mock.calls[2][1].body)).toMatchObject({ name: "가짜학생", registrationMode: mode,
            ...(mode === "restore" ? { studentId: "fake-archived-id" } : {}) });
        await waitFor(() => expect(screen.queryByRole("alert", { name: "재등록 방식 선택" })).toBeNull());
    });

    it("confirms roster removal, sends the selected student ID, and keeps it removed after refresh", async () => {
        const nativeConfirm = vi.spyOn(window, "confirm");
        const fetch = vi.fn().mockResolvedValueOnce(response({ rows: [fakeRow] }))
            .mockResolvedValue(response({ rows: [] }));
        vi.stubGlobal("fetch", fetch);
        render(<ParentCodeAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: /^학생 삭제$/ }));
        const panel = screen.getByRole("region", { name: "학생 삭제 확인" });
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(panel).toHaveTextContent("기존 학습 기록은 보관");
        fireEvent.click(within(panel).getByRole("button", { name: /^삭제 확인$/ }));
        await screen.findByText("표시할 학생이 없습니다.");
        expect(nativeConfirm).not.toHaveBeenCalled();
        expect(within(panel).getByRole("status")).toHaveTextContent("운영 명단에서 삭제했습니다");
        expect(fetch.mock.calls[1][1].method).toBe("DELETE");
        expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ name: fakeRow.name, studentId: fakeRow.studentId });
        fireEvent.click(screen.getByRole("button", { name: "새로고침" }));
        await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
        expect(within(screen.getByRole("table")).queryByText(fakeRow.name)).toBeNull();
    });

    it("does not send a deletion request when the confirmation is cancelled", async () => {
        const fetch = vi.fn().mockResolvedValue(response({ rows: [fakeRow] }));
        vi.stubGlobal("fetch", fetch);
        render(<ParentCodeAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: /^학생 삭제$/ }));
        fireEvent.click(within(screen.getByRole("region", { name: "학생 삭제 확인" })).getByRole("button", { name: "취소" }));
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(within(screen.getByRole("table")).getByText(fakeRow.name)).toBeInTheDocument();
    });

    it("shows a deletion failure next to the confirmation and preserves the row", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({ rows: [fakeRow] }))
            .mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, error: "삭제 권한을 확인하지 못했습니다." }) }));
        render(<ParentCodeAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: /^학생 삭제$/ }));
        const panel = screen.getByRole("region", { name: "학생 삭제 확인" });
        fireEvent.click(within(panel).getByRole("button", { name: /^삭제 확인$/ }));
        expect(await within(panel).findByRole("alert")).toHaveTextContent("삭제 권한을 확인하지 못했습니다.");
        expect(within(screen.getByRole("table")).getByText(fakeRow.name)).toBeInTheDocument();
        expect(within(panel).queryByRole("status")).toBeNull();
    });

    it("loads the saved code after leaving and reopening the page without reissuing", async () => {
        const fetch = vi.fn().mockResolvedValue(response({ rows: [{ ...fakeRow, code: "01234" }] }));
        vi.stubGlobal("fetch", fetch);
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        const first = render(<ParentCodeAdminPage />);
        await screen.findByText("01234");
        first.unmount();
        render(<ParentCodeAdminPage />);
        await screen.findByText("01234");
        fireEvent.click(screen.getByRole("button", { name: "가짜학생 안내문 복사" }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("학부모 인증번호: 01234")));
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(fetch.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
        expect(screen.queryByLabelText("기존 학부모 인증번호")).toBeNull();
    });

    it("copies the previous-version parent portal SMS template with actual login details", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ rows: [fakeRow] })));
        render(<ParentCodeAdminPage />);
        await screen.findByText("12345");
        fireEvent.click(screen.getByRole("button", { name: "가짜학생 안내문 복사" }));
        await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
        const guide = writeText.mock.calls[0][0];
        expect(guide).toBe([
            "[코딩쏙 학부모 포털 안내]",
            "",
            "학생 이름: 가짜학생",
            "학부모 인증번호: 12345",
            "접속 주소: https://www.codingssok.com/parent/feedback",
            "",
            "앱 또는 홈페이지에서 학생 이름과 인증번호를 입력하면 수업 피드백과 학습 현황을 확인할 수 있습니다.",
        ].join("\n"));
        expect(screen.getByLabelText("안내문 내용")).toHaveValue(guide);
        expect(screen.getByText(/이 버튼이 문자를 자동 발송하지는 않습니다/)).toBeInTheDocument();
    });

    it("offers selectable text when browser clipboard access is denied", async () => {
        vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ rows: [fakeRow] })));
        render(<ParentCodeAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: "가짜학생 안내문 복사" }));
        await screen.findByText(/자동 복사가 되지 않았습니다/);
        const textarea = screen.getByLabelText("안내문 내용") as HTMLTextAreaElement;
        fireEvent.focus(textarea);
        expect(textarea.readOnly).toBe(true);
        expect(textarea.selectionEnd - textarea.selectionStart).toBe(textarea.value.length);
    });

    it("never fabricates an old hash-only code or automatically reissues one", async () => {
        const fetch = vi.fn().mockResolvedValue(response({ rows: [{ ...fakeRow, code: "" }] }));
        vi.stubGlobal("fetch", fetch);
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
        render(<ParentCodeAdminPage />);
        await screen.findByText("번호 확인 불가");
        expect(screen.getByRole("button", { name: "가짜학생 안내문 복사" })).toBeEnabled();
        fireEvent.click(screen.getByRole("button", { name: "가짜학생 안내문 복사" }));
        expect(screen.getByRole("region", { name: "안내문 인증번호 확인" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "재발급" }));
        expect(confirm).toHaveBeenCalledWith(expect.stringContaining("기존 번호는 사용할 수 없게 됩니다"));
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("verifies a known code and copies the guide without requesting reissue", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        const fetch = vi.fn().mockResolvedValueOnce(response({ rows: [{ ...fakeRow, code: "" }] }))
            .mockResolvedValueOnce(response({ verified: true }));
        vi.stubGlobal("fetch", fetch);
        render(<ParentCodeAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: "가짜학생 안내문 복사" }));
        fireEvent.change(screen.getByLabelText("기존 학부모 인증번호"), { target: { value: "01234" } });
        fireEvent.click(screen.getByRole("button", { name: "기존 번호 확인 후 복사" }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("학부모 인증번호: 01234")));
        expect(fetch.mock.calls[1][0]).toBe("/api/teacher/parent-code-guide");
        expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ name: fakeRow.name, studentId: fakeRow.studentId, code: "01234" });
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("does not copy a wrong number or replace it with an automatic reissue", async () => {
        const writeText = vi.fn();
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        const fetch = vi.fn().mockResolvedValueOnce(response({ rows: [{ ...fakeRow, code: "" }] }))
            .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "번호가 일치하지 않습니다." }) });
        vi.stubGlobal("fetch", fetch);
        render(<ParentCodeAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: "가짜학생 안내문 복사" }));
        fireEvent.change(screen.getByLabelText("기존 학부모 인증번호"), { target: { value: "99999" } });
        fireEvent.click(screen.getByRole("button", { name: "기존 번호 확인 후 복사" }));
        await screen.findByRole("alert");
        expect(writeText).not.toHaveBeenCalled();
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("shows and copies a just-issued code even before the database display upgrade", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        vi.stubGlobal("fetch", vi.fn()
            .mockResolvedValueOnce(response({ rows: [] }))
            .mockResolvedValueOnce(response({ rows: [{ ...fakeRow, code: "" }], issuedCode: "01234", issuedStudentNames: [fakeRow.name], warning: "DB 설정 미적용" })));
        render(<ParentCodeAdminPage />);
        await waitFor(() => expect(screen.getByRole("button", { name: "코드 발급" })).toBeEnabled());
        fireEvent.change(screen.getByPlaceholderText("학생 이름"), { target: { value: fakeRow.name } });
        fireEvent.click(screen.getByRole("button", { name: "코드 발급" }));
        await screen.findByText("이번에 발급한 번호 01234");
        expect(screen.getByText("DB 설정 미적용")).toBeInTheDocument();
        expect(within(screen.getByRole("table")).getByText("01234")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "가짜학생 안내문 복사" }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("학부모 인증번호: 01234")));
    });

    it("does not expose inactive codes or keep guide text after refreshing", async () => {
        vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
        vi.stubGlobal("fetch", vi.fn()
            .mockResolvedValueOnce(response({ rows: [fakeRow] }))
            .mockResolvedValueOnce(response({ rows: [{ ...fakeRow, source: "inactive" }] })));
        render(<ParentCodeAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: "가짜학생 안내문 복사" }));
        await screen.findByLabelText("안내문 내용");
        fireEvent.click(screen.getByRole("button", { name: "새로고침" }));
        await screen.findByText("번호 확인 불가");
        expect(screen.queryByText("12345")).toBeNull();
        expect(screen.queryByLabelText("안내문 내용")).toBeNull();
        expect(screen.getByRole("button", { name: "가짜학생 안내문 복사" })).toBeDisabled();
    });
});

describe("fresh roster registration screen", () => {
    it("does not offer the legacy seed action before the server confirms its mode", () => {
        vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
        render(<ParentCodeAdminPage />);
        expect(screen.queryByRole("button", { name: "기준표 전체 활성화" })).toBeNull();
        expect(screen.getByRole("button", { name: "코드 발급" })).toBeDisabled();
    });

    it("shows an empty fresh roster and explains that students still need to sign up", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, secureMode: true, canMutate: true, rows: [] }) }));
        render(<ParentCodeAdminPage />);

        await waitFor(() => expect(screen.getByText("표시할 학생이 없습니다.")).toBeInTheDocument());
        expect(screen.queryByRole("button", { name: "기준표 전체 활성화" })).toBeNull();
        expect(screen.getByRole("region", { name: "학생 등록 안내" })).toHaveTextContent("명부 등록만으로 학생 로그인이 완료되지는 않습니다.");
        expect(screen.getByRole("region", { name: "학생 등록 안내" })).toHaveTextContent("학부모 인증번호 5자리");
        expect(screen.getByRole("link", { name: "학생 회원가입 화면" })).toHaveAttribute("href", "/login");
        expect(screen.getByRole("button", { name: "코드 발급" })).toBeEnabled();
    });

    it("does not fall back to legacy registration actions after a server error", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ success: false, error: "목록 확인 실패" }) }));
        render(<ParentCodeAdminPage />);
        await waitFor(() => expect(screen.getByText("목록 확인 실패")).toBeInTheDocument());
        expect(screen.queryByRole("button", { name: "기준표 전체 활성화" })).toBeNull();
        expect(screen.getByRole("button", { name: "코드 발급" })).toBeDisabled();
    });
});
