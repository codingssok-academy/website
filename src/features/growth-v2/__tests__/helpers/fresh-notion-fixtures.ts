export const fakeNotionStudent = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "가짜학생" };
export const fakeOtherStudentId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const fakeNotionConnection = { apiKey: "fake-fresh-key", databaseId: "11111111-1111-4111-8111-111111111111" };
export const fakeNotionPageId = "33333333-3333-4333-8333-333333333333";
export function fakeNotionPage(overrides: Record<string, unknown> = {}) {
    return {
        object: "page", id: fakeNotionPageId, archived: false, in_trash: false,
        last_edited_time: "2026-09-07T00:00:00.000Z",
        parent: { type: "database_id", database_id: fakeNotionConnection.databaseId },
        properties: {
            "학생 ID": { type: "rich_text", rich_text: [{ plain_text: fakeNotionStudent.id }] },
            "학생 이름": { type: "rich_text", rich_text: [{ plain_text: fakeNotionStudent.name }] },
            "피드백 상태": { type: "status", status: { name: "완료" } },
            "학부모 공개": { type: "checkbox", checkbox: true },
            "피드백 날짜": { type: "date", date: { start: "2026-09-07" } },
            "비공개 메모": { type: "rich_text", rich_text: [{ plain_text: "절대공개금지" }] },
        },
        url: "https://notion.invalid/private-page",
        ...overrides,
    };
}
export function fakeNotionList(results: unknown[], nextCursor: string | null = null) {
    return { object: "list", results, has_more: nextCursor !== null, next_cursor: nextCursor };
}
export function fakeNotionTextBlock(type: string, plainText: string) {
    return { object: "block", type, [type]: { rich_text: [{ plain_text: plainText }] } };
}
