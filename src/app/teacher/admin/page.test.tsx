import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./context", () => ({ useAdmin: () => ({ loading: false }) }));

import ParentCodeAdminPage from "./page";

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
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
