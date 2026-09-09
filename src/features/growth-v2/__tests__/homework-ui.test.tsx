import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, AuthChangeEvent } from "@supabase/supabase-js";

const fake = vi.hoisted(() => ({
    user: { id: "10000000-0000-4000-8000-000000000001", studentId: "20000000-0000-4000-8000-000000000001", name: "테스트 학생 A" } as { id: string; studentId: string; name: string } | null,
    getUser: vi.fn(), onAuth: vi.fn(), roster: vi.fn(), select: vi.fn(), eq: vi.fn(), order: vi.fn(), unsubscribe: vi.fn(),
    navigate: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: fake.user, loading: false }) }));
vi.mock("@/lib/supabase", () => ({ createClient: () => ({ auth: { getUser: fake.getUser, onAuthStateChange: fake.onAuth }, from: () => ({ select: fake.select }) }) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => "/teacher/admin/homework", useRouter: () => ({ push: fake.navigate }) }));
vi.mock("next/image", () => ({ default: ({ alt }: { alt: string }) => <span>{alt}</span> }));
vi.mock("@/app/teacher/admin/context", () => ({ useAdmin: () => ({ currentTeacher: null }) }));
vi.mock("framer-motion", () => ({
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    motion: {
        div: ({ children, ...props }: React.ComponentProps<"div"> & Record<string, unknown>) => {
            const clean = { ...props }; delete clean.initial; delete clean.animate; delete clean.exit; delete clean.transition;
            return <div {...clean}>{children}</div>;
        },
        button: ({ children, ...props }: React.ComponentProps<"button"> & Record<string, unknown>) => {
            const clean = { ...props }; delete clean.whileTap;
            return <button {...clean}>{children}</button>;
        },
    },
}));

import StudentHomeworkPage from "@/app/dashboard/learning/homework/page";
import HomeworkAdminPage from "@/app/teacher/admin/homework/page";
import HomeworkBanner from "@/components/ui/HomeworkBanner";
import AdminSidebar from "@/app/teacher/admin/components/AdminSidebar";
import { parseHomeworkPage } from "../homework/homework-client";

const STUDENT_A = "20000000-0000-4000-8000-000000000001";
const STUDENT_B = "20000000-0000-4000-8000-000000000002";
const TEACHER = "30000000-0000-4000-8000-000000000001";
const row = (changes: Record<string, unknown> = {}) => ({ id: "40000000-0000-4000-8000-000000000001", student_id: STUDENT_A, student_name: "테스트 학생 A", title: "반복문 연습", description: "가짜 숙제 설명", status: "pending", assigned_at: "2026-09-09T01:00:00Z", due_date: "2026-09-10", completed_at: null, ...changes });
const page = (rows = [row()], changes: Record<string, unknown> = {}) => ({ homeworks: rows, pendingCount: rows.filter(item => item.status !== "completed").length, freshMode: true, source: "native-growth", truncated: false, nextOffset: null, ...changes });
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const deferred = () => { let resolve!: (value: Response) => void; const promise = new Promise<Response>(r => { resolve = r; }); return { promise, resolve }; };
let fetchMock: ReturnType<typeof vi.fn>;
let authChange: (event: AuthChangeEvent, session: Session | null) => void;

beforeEach(() => {
    fake.user = { id: "10000000-0000-4000-8000-000000000001", studentId: STUDENT_A, name: "테스트 학생 A" };
    fake.getUser.mockReset().mockResolvedValue({ data: { user: { id: TEACHER } }, error: null });
    fake.onAuth.mockReset().mockImplementation(callback => { authChange = callback; return { data: { subscription: { unsubscribe: fake.unsubscribe } } }; });
    fake.select.mockReset().mockReturnValue({ eq: fake.eq });
    fake.eq.mockReset().mockReturnValue({ order: fake.order });
    fake.order.mockReset().mockReturnValue({ limit: fake.roster });
    fake.roster.mockReset().mockResolvedValue({ data: [{ id: STUDENT_A, name: "테스트 학생 A", status: "active" }, { id: STUDENT_B, name: "Alex 테스트", status: "active" }], error: null });
    fetchMock = vi.fn().mockImplementation(() => Promise.resolve(response(page())));
    vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("학생 숙제 화면", () => {
    it("학생 PK와 현재 인증 ID로 조회하며 기한 지난 숙제도 표시한다", async () => {
        fetchMock.mockResolvedValueOnce(response(page([row({ status: "overdue" })])));
        render(<StudentHomeworkPage />);
        expect(await screen.findByText("반복문 연습")).toBeInTheDocument();
        expect(screen.getByText(/기한 지남/)).toBeInTheDocument();
        const params = new URL(String(fetchMock.mock.calls[0][0]), "http://localhost").searchParams;
        expect(params.get("student_id")).toBe(STUDENT_A);
        expect(params.get("expected_user_id")).toBe(fake.user!.id);
        expect(fetchMock.mock.calls[0][1].cache).toBe("no-store");
    });

    it("조회 실패와 재시도 실패를 숙제 없음으로 표시하지 않는다", async () => {
        fetchMock.mockImplementation(() => Promise.resolve(response({ error: "가짜 오류" }, 503)));
        render(<StudentHomeworkPage />);
        expect(await screen.findByRole("alert")).toHaveTextContent("불러오지 못했습니다");
        expect(screen.queryByText("숙제가 없어요")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(await screen.findByRole("alert")).toBeInTheDocument();
        fetchMock.mockResolvedValueOnce(response(page([])));
        fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
        expect(await screen.findByText("숙제가 없어요")).toBeInTheDocument();
    });

    it("저장 중 중복 클릭을 막고 완료 실패 후 다시 시도할 수 있다", async () => {
        const save = deferred();
        fetchMock.mockResolvedValueOnce(response(page())).mockReturnValueOnce(save.promise);
        render(<StudentHomeworkPage />);
        fireEvent.click(await screen.findByRole("button", { name: "반복문 연습 완료" }));
        expect(screen.getByRole("button", { name: "반복문 연습 완료 처리 중" })).toBeDisabled();
        await act(async () => { save.resolve(response({ error: "가짜 실패" }, 500)); });
        expect(await screen.findByRole("alert")).toHaveTextContent("완료 처리에 실패");
        expect(screen.getByText("미완료 (1)")).toBeInTheDocument();
        expect(screen.queryByText("완료 (1)")).not.toBeInTheDocument();
        fetchMock.mockResolvedValueOnce(response({ success: true })).mockResolvedValueOnce(response(page([row({ status: "completed", completed_at: "2026-09-09T02:00:00Z" })])));
        fireEvent.click(screen.getByRole("button", { name: "반복문 연습 완료" }));
        expect(await screen.findByText("완료 (1)")).toBeInTheDocument();
        const body = JSON.parse(fetchMock.mock.calls[1][1].body);
        expect(body.expected_user_id).toBe(fake.user!.id);
    });

    it("계정 전환 후 이전 학생의 늦은 응답을 버린다", async () => {
        const old = deferred();
        fetchMock.mockReturnValueOnce(old.promise).mockResolvedValueOnce(response(page([row({ title: "새 학생 숙제", student_id: STUDENT_B })])));
        const view = render(<StudentHomeworkPage />);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        fake.user = { id: "10000000-0000-4000-8000-000000000002", studentId: STUDENT_B, name: "테스트 학생 B" };
        view.rerender(<StudentHomeworkPage />);
        expect(await screen.findByText("새 학생 숙제")).toBeInTheDocument();
        await act(async () => { old.resolve(response(page())); });
        expect(screen.queryByText("반복문 연습")).not.toBeInTheDocument();
    });

    it("계정이 바뀌면 이미 표시된 숙제도 즉시 감춘다", async () => {
        const next = deferred();
        const view = render(<StudentHomeworkPage />);
        await screen.findByText("반복문 연습");
        fetchMock.mockReturnValueOnce(next.promise);
        fake.user = { id: "10000000-0000-4000-8000-000000000002", studentId: STUDENT_B, name: "테스트 학생 B" };
        view.rerender(<StudentHomeworkPage />);
        expect(screen.queryByText("반복문 연습")).not.toBeInTheDocument();
        await act(async () => { next.resolve(response(page([]))); });
    });

    it("다음 페이지를 이어 표시하고 중복 숙제는 추가하지 않는다", async () => {
        fetchMock.mockResolvedValueOnce(response(page([row()], { truncated: true, nextOffset: 50 })))
            .mockResolvedValueOnce(response(page([row(), row({ id: "40000000-0000-4000-8000-000000000002", title: "이전 숙제" })])));
        render(<StudentHomeworkPage />);
        fireEvent.click(await screen.findByRole("button", { name: "이전 숙제 더 보기" }));
        expect(await screen.findByText("이전 숙제")).toBeInTheDocument();
        expect(screen.getAllByText("반복문 연습")).toHaveLength(1);
        expect(String(fetchMock.mock.calls[1][0])).toContain("offset=50");
    });

    it("완료 요청 중 계정을 바꿨다 돌아와도 이전 처리상태와 늦은 실패를 버린다", async () => {
        const save = deferred();
        const original = fake.user;
        fetchMock.mockResolvedValueOnce(response(page())).mockReturnValueOnce(save.promise);
        const view = render(<StudentHomeworkPage />);
        fireEvent.click(await screen.findByRole("button", { name: "반복문 연습 완료" }));
        fake.user = { id: "10000000-0000-4000-8000-000000000002", studentId: STUDENT_B, name: "테스트 학생 B" };
        view.rerender(<StudentHomeworkPage />);
        expect(await screen.findByRole("button", { name: "반복문 연습 완료" })).toBeEnabled();
        fake.user = original;
        view.rerender(<StudentHomeworkPage />);
        expect(await screen.findByRole("button", { name: "반복문 연습 완료" })).toBeEnabled();
        await act(async () => { save.resolve(response({}, 503)); });
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
});

describe("숙제 알림 배너", () => {
    it("조회 실패를 숨기지 않고 다시 시도한다", async () => {
        fetchMock.mockResolvedValueOnce(response({}, 503));
        render(<HomeworkBanner userName="테스트 학생 A" />);
        expect(await screen.findByRole("alert")).toHaveTextContent("알림을 불러오지 못했습니다");
        fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
        expect(await screen.findByText("숙제 1개가 있어요")).toBeInTheDocument();
        expect(String(fetchMock.mock.calls[0][0])).toContain("pending=true");
    });

    it("배너를 닫은 뒤 다른 계정의 숙제는 다시 표시한다", async () => {
        const view = render(<HomeworkBanner />);
        fireEvent.click(await screen.findByRole("button", { name: "숙제 알림 닫기" }));
        expect(screen.queryByText("숙제 1개가 있어요")).not.toBeInTheDocument();
        fake.user = { id: "10000000-0000-4000-8000-000000000002", studentId: STUDENT_B, name: "테스트 학생 B" };
        view.rerender(<HomeworkBanner />);
        expect(await screen.findByText("숙제 1개가 있어요")).toBeInTheDocument();
    });
});

describe("교사 숙제 화면", () => {
    it("fresh에서는 Notion을 조회하지 않고 RLS 명부의 UUID로 학생을 선택한다", async () => {
        render(<HomeworkAdminPage />);
        await screen.findByText("반복문 연습");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fake.select).toHaveBeenCalledWith("id,name,status");
        expect(fake.eq).toHaveBeenCalledWith("status", "active");
        fireEvent.click(screen.getByRole("button", { name: "Alex 테스트" }));
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(String(fetchMock.mock.calls[1][0])).toContain(`student_id=${STUDENT_B}`);
        expect(String(fetchMock.mock.calls[1][0])).toContain(`expected_user_id=${TEACHER}`);
        expect(fetchMock.mock.calls.some(call => /notion|dashboard/.test(String(call[0])))).toBe(false);
    });

    it("조회 실패와 재시도 실패에서 대기 숙제 없음이나 0개를 확정하지 않는다", async () => {
        fetchMock.mockImplementation(() => Promise.resolve(response({}, 503)));
        render(<HomeworkAdminPage />);
        expect(await screen.findByRole("alert")).toHaveTextContent("숙제를 불러오지 못했습니다");
        expect(screen.queryByText(/대기 숙제 없음/)).not.toBeInTheDocument();
        expect(screen.queryByText("0개 · 대기 0개")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "숙제 다시 시도" }));
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(await screen.findByRole("alert")).toBeInTheDocument();
    });

    it("학생 명부 실패에는 빈 명부인 척하지 않고 API 조회와 출제를 막는다", async () => {
        fake.roster.mockResolvedValueOnce({ data: null, error: { message: "가짜 명부 오류" } });
        render(<HomeworkAdminPage />);
        expect(await screen.findByRole("alert")).toHaveTextContent("학생 목록을 불러오지 못했습니다");
        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.queryByText("숙제 출제")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "학생 목록 다시 시도" }));
        expect(await screen.findByText("반복문 연습")).toBeInTheDocument();
    });

    it("완료 HTTP 실패는 성공 토스트나 완료상태로 바꾸지 않는다", async () => {
        const save = deferred();
        fetchMock.mockResolvedValueOnce(response(page())).mockReturnValueOnce(save.promise);
        render(<HomeworkAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: "반복문 연습 완료" }));
        expect(screen.getByRole("button", { name: "반복문 연습 완료 처리 중" })).toBeDisabled();
        await act(async () => { save.resolve(response({ error: "가짜 오류" }, 500)); });
        expect(await screen.findByRole("alert")).toHaveTextContent("완료 처리에 실패");
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "반복문 연습 완료" })).toBeEnabled();
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).student_id).toBe(STUDENT_A);
        fetchMock.mockResolvedValueOnce(response({ success: true }));
        fireEvent.click(screen.getByRole("button", { name: "반복문 연습 완료" }));
        expect(await screen.findByRole("status")).toHaveTextContent("반복문 연습");
    });

    it("출제는 학생 UUID를 보내고 실패한 입력을 보존하여 재시도한다", async () => {
        render(<HomeworkAdminPage />);
        await screen.findByText("반복문 연습");
        fireEvent.click(screen.getByText("숙제 출제"));
        fireEvent.change(screen.getByLabelText("출제할 학생"), { target: { value: STUDENT_B } });
        fireEvent.change(screen.getByLabelText("숙제 제목"), { target: { value: "가짜 새 숙제" } });
        fireEvent.change(screen.getByLabelText("숙제 설명"), { target: { value: "가짜 출제 내용" } });
        fireEvent.change(screen.getByLabelText("숙제 기한"), { target: { value: "2026-09-20" } });
        const save = deferred();
        fetchMock.mockReturnValueOnce(save.promise);
        fireEvent.click(screen.getByRole("button", { name: "숙제 출제하기" }));
        expect(screen.getByLabelText("숙제 제목")).toBeDisabled();
        await act(async () => { save.resolve(response({}, 503)); });
        expect(await screen.findByRole("alert")).toHaveTextContent("숙제를 출제하지 못했습니다");
        expect(screen.getByLabelText("숙제 제목")).toHaveValue("가짜 새 숙제");
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        const payload = JSON.parse(fetchMock.mock.calls[1][1].body);
        expect(payload).toMatchObject({ student_id: STUDENT_B, title: "가짜 새 숙제", description: "가짜 출제 내용", due_date: "2026-09-20", content_type: "text", expected_user_id: TEACHER });
        fetchMock.mockResolvedValueOnce(response({ homework: row({ title: "가짜 새 숙제" }) })).mockResolvedValueOnce(response(page()));
        fireEvent.click(screen.getByRole("button", { name: "숙제 출제하기" }));
        expect(await screen.findByRole("status")).toHaveTextContent("출제했습니다");
        expect(screen.getByLabelText("숙제 제목")).toHaveValue("");
    });

    it("동명이인은 고유 식별 꼬리표로 구분하며 선택값은 UUID다", async () => {
        fake.roster.mockResolvedValueOnce({ data: [{ id: STUDENT_A, name: "동명 테스트", status: "active" }, { id: STUDENT_B, name: "동명 테스트", status: "active" }], error: null });
        render(<HomeworkAdminPage />);
        await screen.findByRole("button", { name: "동명 테스트 · 000001" });
        const select = screen.getByLabelText("출제할 학생");
        expect(within(select).getByRole("option", { name: "동명 테스트 · 000002" })).toHaveValue(STUDENT_B);
    });

    it("teacher 계정전환 때 이전 학생목록/숙제/폼값을 남기지 않는다", async () => {
        render(<HomeworkAdminPage />);
        await screen.findByText("반복문 연습");
        fireEvent.change(screen.getByLabelText("숙제 제목"), { target: { value: "이전 교사 입력" } });
        const next = deferred();
        fetchMock.mockReturnValueOnce(next.promise);
        await act(async () => { authChange("SIGNED_IN", { user: { id: "30000000-0000-4000-8000-000000000002" } } as Session); });
        expect(screen.queryByText("반복문 연습")).not.toBeInTheDocument();
        await act(async () => { next.resolve(response(page([]))); });
        expect(await screen.findByLabelText("숙제 제목")).toHaveValue("");
    });

    it("완료 요청 중 교사가 바뀌면 늦은 성공을 새 교사 화면에 표시하지 않는다", async () => {
        const save = deferred();
        fetchMock.mockResolvedValueOnce(response(page())).mockReturnValueOnce(save.promise);
        render(<HomeworkAdminPage />);
        fireEvent.click(await screen.findByRole("button", { name: "반복문 연습 완료" }));
        await act(async () => { authChange("SIGNED_IN", { user: { id: "30000000-0000-4000-8000-000000000002" } } as Session); });
        expect(await screen.findByRole("button", { name: "반복문 연습 완료" })).toBeEnabled();
        await act(async () => { save.resolve(response({ success: true })); });
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "반복문 연습 완료" })).toBeEnabled();
    });

    it("관리자 메뉴와 모바일 헤더에서 숙제 관리로 이동할 수 있다", () => {
        render(<AdminSidebar />);
        const buttons = screen.getAllByRole("button", { name: "숙제 관리" });
        expect(buttons).toHaveLength(2);
        buttons.forEach(button => fireEvent.click(button));
        expect(fake.navigate).toHaveBeenLastCalledWith("/teacher/admin/homework");
    });

    it("레거시는 기존 Notion 과제를 합치며 해당 조회 실패도 표시한다", async () => {
        fetchMock.mockImplementation((url: string) => {
            if (url === "/api/homework/all-notion") return Promise.resolve(response({ homeworks: [{ id: "notion-fake", title: "기존 과제", student_name: "테스트 학생 A" }] }));
            if (url === "/api/homework/complete") return Promise.resolve(response({ refs: [] }));
            return Promise.resolve(response(page([], { freshMode: false, source: undefined })));
        });
        render(<HomeworkAdminPage />);
        expect(await screen.findByText("기존 과제")).toBeInTheDocument();
        expect(screen.getByText("Notion 과제")).toBeInTheDocument();
    });

    it("레거시 Notion 조회 오류는 빈 과제로 무시하지 않는다", async () => {
        fetchMock.mockImplementation((url: string) => {
            if (url === "/api/homework/all-notion") return Promise.resolve(response({}, 503));
            if (url === "/api/homework/complete") return Promise.resolve(response({ refs: [] }));
            return Promise.resolve(response(page([], { freshMode: false, source: undefined })));
        });
        render(<HomeworkAdminPage />);
        expect(await screen.findByRole("alert")).toHaveTextContent("숙제를 불러오지 못했습니다");
        expect(screen.queryByText(/대기 숙제 없음/)).not.toBeInTheDocument();
    });
});

describe("숙제 응답 검증", () => {
    it.each([{ homeworks: [], pendingCount: "0" }, { homeworks: null, pendingCount: 0 }, page([row({ status: "unknown" })]), page([], { nextOffset: -1 })])("형식 오류를 정상 0건으로 바꾸지 않는다", data => {
        expect(() => parseHomeworkPage(data)).toThrow();
    });
});
