import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { NativeFeedbackError, readNativeParentFeedback } from "../parent/native-feedback";
import { nativeFeedbackRow, nativeFeedbackStudent as student, nativeOtherStudentId } from "./helpers/native-feedback-fixture";

function serviceFixture(replies: { data: unknown; error?: unknown }[]) {
    const queries: Record<string, ReturnType<typeof vi.fn>>[] = [];
    const from = vi.fn(() => {
        const reply = replies.shift() || { data: null, error: new Error("Unexpected query") };
        const chain: Record<string, unknown> = {};
        const query: Record<string, ReturnType<typeof vi.fn>> = {};
        for (const method of ["select", "eq", "order", "in", "limit", "abortSignal"]) chain[method] = query[method] = vi.fn(() => chain);
        chain.then = (resolve: (result: unknown) => unknown) => Promise.resolve(reply).then(resolve);
        queries.push(query);
        return chain;
    });
    return { service: { from } as unknown as SupabaseClient, from, queries };
}

describe("native parent feedback public snapshot", () => {
    it("maps only public fields into the existing cards and orders newest month first", async () => {
        const older = nativeFeedbackRow({ id: "44444444-4444-4444-8444-444444444444", period_month: "2026-08-01" });
        const latest = nativeFeedbackRow({ improvements: "절대공개금지 보완점", teacher_memo: "절대공개금지 내부메모", created_by: "private-staff" });
        const { service, from, queries } = serviceFixture([{ data: [older, latest] }, { data: [latest, older] }]);
        const result = await readNativeParentFeedback(service, student);
        expect(result[0]).toEqual({ id: latest.id, date: "2026-09-01", status: "완료", source: "native-growth", studentName: student.name,
            contentLearned: "가짜 반복문 수업\n\n수업 요약\n가짜 수업 요약", homework: "가짜 다음 프로젝트", attitude: "",
            understanding: "가짜 문제를 끝까지 해결했어요.", notes: "가짜 학부모 안내", files: [] });
        expect(result[1].date).toBe("2026-08-01");
        expect(JSON.stringify(result)).not.toContain("절대공개금지");
        expect(JSON.stringify(result)).not.toContain("private-staff");
        expect(from).toHaveBeenCalledTimes(2);
        for (const query of queries) {
            expect(query.eq).toHaveBeenCalledWith("student_id", student.id);
            expect(query.eq).toHaveBeenCalledWith("status", "published");
            expect(query.abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
            expect(query.select.mock.calls[0][0]).not.toMatch(/improvements|note|created_by|updated_by|\*/);
        }
        expect(queries[0].order).toHaveBeenCalledWith("period_month", { ascending: false });
        expect(queries[0].limit).toHaveBeenCalledWith(101);
    });

    it("returns verified empty history without querying attachments or internal records", async () => {
        const { service, from } = serviceFixture([{ data: [] }]);
        expect(await readNativeParentFeedback(service, student)).toEqual([]);
        expect(from).toHaveBeenCalledTimes(1);
        expect(from).toHaveBeenCalledWith("student_growth_records");
    });

    it.each([
        { status: "draft" }, { status: "archived" }, { student_id: nativeOtherStudentId },
        { published_at: null }, { updated_at: "invalid" }, { period_month: "2026-13-01" },
        { learned_concepts: "x".repeat(8001) }, { next_goal: null },
    ])("rejects invalid or nonpublic rows", async patch => {
        const { service } = serviceFixture([{ data: [nativeFeedbackRow(patch)] }]);
        await expect(readNativeParentFeedback(service, student)).rejects.toMatchObject({ reason: "invalid" });
    });

    it("does not truncate an oversized history into success", async () => {
        const { service } = serviceFixture([{ data: Array.from({ length: 101 }, () => nativeFeedbackRow()) }]);
        await expect(readNativeParentFeedback(service, student)).rejects.toMatchObject({ reason: "limit" });
    });

    it("bounds the total public text without truncating an individual report", async () => {
        const records = Array.from({ length: 7 }, (_, index) => nativeFeedbackRow({
            id: `33333333-3333-4333-8333-${String(index).padStart(12, "0")}`,
            learned_concepts: "가".repeat(8000), strengths: "나".repeat(8000), next_goal: "다".repeat(8000),
            lesson_summary: "라".repeat(8000), parent_message: "마".repeat(8000),
        }));
        const { service, from } = serviceFixture([{ data: records }]);
        await expect(readNativeParentFeedback(service, student)).rejects.toMatchObject({ reason: "limit" });
        expect(from).toHaveBeenCalledTimes(1);
    });

    it.each([{ changed: [] }, { changed: [nativeFeedbackRow({ status: "archived" })] }, { changed: [nativeFeedbackRow({ updated_at: "2026-09-09T04:00:00Z" })] }])(
        "rejects content if publication changes during the read", async ({ changed }) => {
            const { service } = serviceFixture([{ data: [nativeFeedbackRow()] }, { data: changed }]);
            await expect(readNativeParentFeedback(service, student)).rejects.toMatchObject({ reason: "changed" });
        },
    );

    it.each([{ data: null }, { data: [], error: { message: "private error" } }])("does not disguise DB failure as empty feedback", async reply => {
        const { service } = serviceFixture([reply]);
        await expect(readNativeParentFeedback(service, student)).rejects.toBeInstanceOf(NativeFeedbackError);
    });
});
