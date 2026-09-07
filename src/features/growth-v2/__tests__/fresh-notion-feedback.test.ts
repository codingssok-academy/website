import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFreshNotionFeedback } from "../parent/fresh-notion-feedback";
import {
    fakeNotionConnection as connection, fakeNotionStudent as student,
    fakeNotionPage, fakeNotionPageId, fakeOtherStudentId,
    fakeNotionList as list, fakeNotionTextBlock as block,
} from "./helpers/fresh-notion-fixtures";

const fetchMock = vi.fn();
function reply(value: unknown) { fetchMock.mockResolvedValueOnce(Response.json(value)); }
function read() { return readFreshNotionFeedback(student, connection); }
function withProperty(name: string, property: unknown) {
    return fakeNotionPage({ properties: { ...fakeNotionPage().properties, [name]: property } });
}

describe("fresh Notion published-child feedback", () => {
    beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal("fetch", fetchMock); });
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

    it("queries by student UUID AND completion AND explicit publication, never by name", async () => {
        reply(list([]));
        expect(await read()).toEqual([]);
        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`https://api.notion.com/v1/databases/${connection.databaseId}/query`);
        expect(JSON.parse(options.body).filter).toEqual({ and: [
            { property: "학생 ID", rich_text: { equals: student.id } },
            { property: "피드백 상태", status: { equals: "완료" } },
            { property: "학부모 공개", checkbox: { equals: true } },
        ] });
        expect(options.body).not.toContain(student.name);
        expect(options.headers.Authorization).toBe("Bearer fake-fresh-key");
        expect(options.headers["Notion-Version"]).toBe("2022-06-28");
        expect(options.cache).toBe("no-store");
        expect(options.redirect).toBe("error");
    });

    it.each([
        ["another child with the same name", withProperty("학생 ID", { type: "rich_text", rich_text: [{ plain_text: fakeOtherStudentId }] })],
        ["missing ID", withProperty("학생 ID", undefined)],
        ["wrong ID property type", withProperty("학생 ID", { type: "title", rich_text: [{ plain_text: student.id }] })],
        ["draft", withProperty("피드백 상태", { type: "status", status: { name: "작성 중" } })],
        ["missing status", withProperty("피드백 상태", undefined)],
        ["not published", withProperty("학부모 공개", { type: "checkbox", checkbox: false })],
        ["missing publication", withProperty("학부모 공개", undefined)],
        ["truthy non-checkbox", withProperty("학부모 공개", { type: "checkbox", checkbox: "true" })],
        ["another database", fakeNotionPage({ parent: { type: "database_id", database_id: fakeOtherStudentId } })],
        ["missing parent", fakeNotionPage({ parent: undefined })],
        ["archived", fakeNotionPage({ archived: true })],
        ["trash", fakeNotionPage({ in_trash: true })],
        ["missing revision", fakeNotionPage({ last_edited_time: undefined })],
        ["path instead of page UUID", fakeNotionPage({ id: "../private" })],
    ])("rejects %s before fetching any details", async (_label, page) => {
        reply(list([page]));
        expect(await read()).toEqual([]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("returns only public sections and explicitly public HTTPS attachments", async () => {
        const page = fakeNotionPage();
        reply(list([page]));
        reply(list([
            block("paragraph", "머리말 비공개"),
            block("heading_2", "1. 배운 내용"), block("paragraph", "가짜 반복문 수업"),
            block("heading_2", "내부 메모"), block("paragraph", "절대공개금지"),
            { type: "file", file: { external: { url: "https://files.invalid/private.txt" } } },
            block("heading_2", "특이사항"), block("paragraph", "내부 평가"),
            block("heading_2", "학부모 안내"), block("paragraph", "가짜 안내문"),
            block("heading_1", "내부 검토"), block("paragraph", "제목뒤 비공개"),
            block("heading_2", "학부모 공개 첨부"),
            { type: "file", file: { name: "가짜 결과물", external: { url: "https://files.invalid/public.txt" } } },
            { type: "file", file: { external: { url: "javascript:alert(1)" } } },
            { type: "file", file: { external: { url: "https://user:pass@files.invalid/secret" } } },
        ]));
        reply(page);
        expect(await read()).toEqual([{
            id: fakeNotionPageId, studentName: student.name, status: "완료", date: "2026-09-07",
            contentLearned: "가짜 반복문 수업", homework: "", attitude: "", understanding: "", notes: "가짜 안내문",
            files: [{ name: "가짜 결과물", url: "https://files.invalid/public.txt", type: "file" }],
        }]);
        expect(fetchMock.mock.calls[2][0]).toBe(`https://api.notion.com/v1/pages/${fakeNotionPageId}`);
    });

    it("reads subsequent query and body pages without dropping history or resetting sections", async () => {
        const page = fakeNotionPage();
        reply(list([], "query-next")); reply(list([page]));
        reply(list([block("heading_2", "배운 내용")], "body-next"));
        reply(list([block("paragraph", "두 번째 페이지 가짜 내용")])); reply(page);
        expect((await read())[0].contentLearned).toBe("두 번째 페이지 가짜 내용");
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).start_cursor).toBe("query-next");
        expect(fetchMock.mock.calls[3][0]).toContain("&start_cursor=body-next");
    });

    it.each([
        ["publication revoked", withProperty("학부모 공개", { type: "checkbox", checkbox: false })],
        ["owner changed", withProperty("학생 ID", { type: "rich_text", rich_text: [{ plain_text: fakeOtherStudentId }] })],
        ["content edited", fakeNotionPage({ last_edited_time: "2026-09-07T00:01:00.000Z" })],
        ["page moved", fakeNotionPage({ parent: { type: "page_id", page_id: fakeOtherStudentId } })],
        ["wrong page returned", fakeNotionPage({ id: fakeOtherStudentId })],
    ])("returns no snapshot when %s during the read", async (_label, current) => {
        reply(list([fakeNotionPage()])); reply(list([block("paragraph", "가짜 내용")])); reply(current);
        await expect(read()).rejects.toMatchObject({ reason: "changed" });
    });

    it("rejects a non-UUID student without any external request", async () => {
        await expect(readFreshNotionFeedback({ ...student, id: "reference:fake" }, connection)).rejects.toMatchObject({ reason: "invalid" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects repeated pagination cursors rather than returning partial success", async () => {
        reply(list([], "repeat")); reply(list([], "repeat"));
        await expect(read()).rejects.toMatchObject({ reason: "invalid" });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("does not turn a failed details request into an empty successful record", async () => {
        reply(list([fakeNotionPage()]));
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
        await expect(read()).rejects.toMatchObject({ reason: "unavailable" });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("keeps the timeout active while reading the response body, then clears the timer", async () => {
        vi.useFakeTimers();
        fetchMock.mockImplementationOnce(async (_url, options) => ({
            ok: true,
            json: () => new Promise((_resolve, reject) => {
                options.signal.addEventListener("abort", () => reject(new DOMException("fake body timeout", "AbortError")));
            }),
        }));
        const assertion = expect(read()).rejects.toMatchObject({ reason: "timeout" });
        await vi.advanceTimersByTimeAsync(4001);
        await assertion;
        expect(vi.getTimerCount()).toBe(0);
    });

    it("stops at the overall deadline before making the next request", async () => {
        const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
        fetchMock.mockImplementationOnce(async () => {
            clock.mockReturnValue(27_000);
            return Response.json(list([], "next"));
        });
        await expect(read()).rejects.toMatchObject({ reason: "timeout" });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("rejects an overlong history rather than returning the first 20 pages", async () => {
        for (let index = 0; index < 20; index += 1) reply(list([], "page-" + index));
        await expect(read()).rejects.toMatchObject({ reason: "invalid" });
        expect(fetchMock).toHaveBeenCalledTimes(20);
    });
});
