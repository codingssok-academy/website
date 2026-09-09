import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { freshLearningPeriod, readFreshCourseSummaries, readFreshLearningActivities, readFreshXpHistory, seoulDate, summarizeFreshXp } from "../parent/fresh-learning-summary";

const userId = "fake-auth-a";
const period = freshLearningPeriod(Date.parse("2026-09-09T15:10:00Z"));
const course = {
    user_id: userId, course_id: "3", progress: 25, completed_lessons: ["private-unit-a", "private-unit-b"],
    is_completed: false, updated_at: "2026-09-09T15:00:00Z",
};
const activity = (index: number) => ({
    id: `fake-activity-${index}`, user_id: userId, event_type: "page_view", course_title: "가짜 과정",
    unit_title: "가짜 단원", page_title: "가짜 페이지", duration_seconds: 60, created_at: "2026-09-09T15:01:00Z",
});
const xp = (index: number) => ({
    id: `fake-xp-${index}`, user_id: userId, action_type: "lesson_view", xp_amount: 2,
    created_at: "2026-09-09T15:01:00Z",
});

function fixture(rows: unknown[], error: unknown = null) {
    const queries: ReturnType<typeof query>[] = [];
    function query() {
        let first = 0;
        let last = rows.length - 1;
        const builder = {
            select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(), gte: vi.fn(), lt: vi.fn(),
            range: vi.fn(), abortSignal: vi.fn(),
            then: (resolve: (value: { data: unknown[]; error: unknown }) => unknown) =>
                Promise.resolve({ data: rows.slice(first, last + 1), error }).then(resolve),
        };
        for (const method of [builder.select, builder.eq, builder.order, builder.limit, builder.gte, builder.lt, builder.abortSignal]) {
            method.mockReturnValue(builder);
        }
        builder.range.mockImplementation((start: number, end: number) => { first = start; last = end; return builder; });
        return builder;
    }
    const from = vi.fn(() => { const builder = query(); queries.push(builder); return builder; });
    return { service: { from } as unknown as SupabaseClient, from, queries };
}

describe("fresh parent learning summary", () => {
    it("uses 30 Korean calendar days and the request time as its upper bound", () => {
        expect(period).toEqual({
            scope: "last_30_days", periodStart: "2026-08-12", periodEnd: "2026-09-10", timeZone: "Asia/Seoul",
            fromIso: "2026-08-11T15:00:00.000Z", untilIso: "2026-09-09T15:10:00.000Z",
        });
        expect(seoulDate("2026-09-09T14:59:59Z")).toBe("2026-09-09");
        expect(seoulDate("2026-09-09T15:00:00Z")).toBe("2026-09-10");
    });
    it("returns course counts without student IDs or individual lesson IDs", async () => {
        const { service, queries } = fixture([course]);
        const result = await readFreshCourseSummaries(service, userId);
        expect(result).toEqual({ data: [{ courseId: "3", progress: 25, completedLessonsCount: 2, isCompleted: false, updatedAt: course.updated_at }], error: false });
        expect(queries[0].eq).toHaveBeenCalledWith("user_id", userId);
        expect(queries[0].limit).toHaveBeenCalledWith(201);
        expect(JSON.stringify(result)).not.toMatch(/private-unit|fake-auth|completed_lessons/);
    });
    it("treats an empty successful course query as normal no-learning state", async () => {
        expect(await readFreshCourseSummaries(fixture([]).service, userId)).toEqual({ data: [], error: false });
    });
    it.each([
        ["another student", { ...course, user_id: "fake-auth-b" }],
        ["invalid percentage", { ...course, progress: 101 }],
        ["invalid lessons", { ...course, completed_lessons: [1] }],
        ["invalid timestamp", { ...course, updated_at: "invalid" }],
    ])("fails closed for %s course data", async (_label, row) => {
        expect(await readFreshCourseSummaries(fixture([row]).service, userId)).toEqual({ data: [], error: true });
    });
    it("does not turn a failed course query into an empty success", async () => {
        expect(await readFreshCourseSummaries(fixture([], { code: "42501" }).service, userId)).toEqual({ data: [], error: true });
    });
    it("rejects more than 200 courses rather than returning a truncated list", async () => {
        const rows = Array.from({ length: 201 }, (_, index) => ({ ...course, course_id: String(index) }));
        expect(await readFreshCourseSummaries(fixture(rows).service, userId)).toEqual({ data: [], error: true });
    });
    it("reads the second activity page with the same owner and period filters", async () => {
        const { service, queries } = fixture(Array.from({ length: 201 }, (_, index) => activity(index)));
        const result = await readFreshLearningActivities(service, userId, period);
        expect(result.error).toBe(false);
        expect(result.data).toHaveLength(201);
        expect(queries).toHaveLength(2);
        expect(queries[0].range).toHaveBeenCalledWith(0, 199);
        expect(queries[1].range).toHaveBeenCalledWith(200, 399);
        for (const query of queries) {
            expect(query.eq).toHaveBeenCalledWith("user_id", userId);
            expect(query.gte).toHaveBeenCalledWith("created_at", period.fromIso);
            expect(query.lt).toHaveBeenCalledWith("created_at", period.untilIso);
        }
        expect(JSON.stringify(result)).not.toMatch(/fake-auth|fake-activity/);
    });
    it.each([2000, 2001])("checks the cap without silently truncating %i activity rows", async (count) => {
        const { service, queries } = fixture(Array.from({ length: count }, (_, index) => activity(index)));
        const result = await readFreshLearningActivities(service, userId, period);
        expect(result.error).toBe(count > 2000);
        expect(result.data).toHaveLength(count > 2000 ? 0 : 2000);
        expect(queries).toHaveLength(11);
        expect(queries[10].range).toHaveBeenCalledWith(2000, 2000);
    });
    it.each([
        ["another student", { ...activity(1), user_id: "fake-auth-b" }],
        ["outside the period", { ...activity(1), created_at: "2026-07-01T00:00:00Z" }],
        ["invalid duration", { ...activity(1), duration_seconds: -1 }],
    ])("rejects %s activity instead of including it in totals", async (_label, row) => {
        expect(await readFreshLearningActivities(fixture([row]).service, userId, period)).toEqual({ data: [], error: true });
    });
    it("rejects duplicate activity rows across pagination", async () => {
        expect(await readFreshLearningActivities(fixture([activity(1), activity(1)]).service, userId, period)).toEqual({ data: [], error: true });
    });
    it("does not turn activity query errors into zero minutes", async () => {
        expect(await readFreshLearningActivities(fixture([], { code: "42501" }).service, userId, period)).toEqual({ data: [], error: true });
    });
});

describe("fresh parent XP history", () => {
    it("reads more than 200 XP rows with stable owner, period and ordering filters", async () => {
        const { service, queries } = fixture(Array.from({ length: 201 }, (_, index) => xp(index)));
        const result = await readFreshXpHistory(service, userId, period);
        expect(result.error).toBe(false);
        expect(result.data).toHaveLength(201);
        expect(summarizeFreshXp(result.data, period).today).toBe(402);
        expect(queries).toHaveLength(2);
        expect(queries[0].range).toHaveBeenCalledWith(0, 199);
        expect(queries[1].range).toHaveBeenCalledWith(200, 399);
        for (const query of queries) {
            expect(query.eq).toHaveBeenCalledWith("user_id", userId);
            expect(query.gte).toHaveBeenCalledWith("created_at", period.fromIso);
            expect(query.lt).toHaveBeenCalledWith("created_at", period.untilIso);
            expect(query.order).toHaveBeenCalledWith("created_at", { ascending: false });
            expect(query.order).toHaveBeenCalledWith("id", { ascending: false });
        }
        expect(JSON.stringify(result)).not.toMatch(/fake-auth|fake-xp|user_id/);
    });
    it.each([2000, 2001])("probes beyond the limit without silently truncating %i XP rows", async (count) => {
        const { service, queries } = fixture(Array.from({ length: count }, (_, index) => xp(index)));
        const result = await readFreshXpHistory(service, userId, period);
        expect(result.error).toBe(count > 2000);
        expect(result.data).toHaveLength(count > 2000 ? 0 : 2000);
        expect(queries).toHaveLength(11);
        expect(queries[10].range).toHaveBeenCalledWith(2000, 2000);
        if (count === 2000) expect(summarizeFreshXp(result.data, period).today).toBe(4000);
    });
    it("aggregates Korean calendar days including midnight, the weekly boundary and negative penalties", async () => {
        const { service } = fixture([
            { ...xp(1), xp_amount: 10, created_at: "2026-09-09T15:00:00Z" },
            { ...xp(2), action_type: "wrong_answer", xp_amount: -15 },
            { ...xp(3), xp_amount: 30, created_at: "2026-09-09T14:59:59Z" },
            { ...xp(4), xp_amount: 7, created_at: "2026-09-03T15:00:00Z" },
            { ...xp(5), xp_amount: 999, created_at: "2026-09-03T14:59:59Z" },
        ]);
        const result = await readFreshXpHistory(service, userId, period);
        expect(result.error).toBe(false);
        expect(summarizeFreshXp(result.data, period)).toEqual({
            today: -5,
            weekly: [
                { date: "2026-09-04", xp: 7 }, { date: "2026-09-05", xp: 0 },
                { date: "2026-09-06", xp: 0 }, { date: "2026-09-07", xp: 0 },
                { date: "2026-09-08", xp: 0 }, { date: "2026-09-09", xp: 30 },
                { date: "2026-09-10", xp: -5 },
            ],
        });
        expect(summarizeFreshXp(result.data, period)).not.toHaveProperty("total");
    });
    it.each([
        ["wrong owner", { ...xp(1), user_id: "other-auth" }],
        ["fractional XP", { ...xp(1), xp_amount: 1.5 }],
        ["non-numeric XP", { ...xp(1), xp_amount: "5" }],
        ["unsafe XP", { ...xp(1), xp_amount: Number.MAX_SAFE_INTEGER }],
        ["non-finite XP", { ...xp(1), xp_amount: Infinity }],
        ["empty action", { ...xp(1), action_type: "" }],
        ["invalid timestamp", { ...xp(1), created_at: "invalid" }],
        ["outside the period", { ...xp(1), created_at: "2026-08-11T14:59:59Z" }],
        ["at the exclusive request-time bound", { ...xp(1), created_at: period.untilIso }],
    ])("fails closed for %s rather than changing totals", async (_label, row) => {
        expect(await readFreshXpHistory(fixture([row]).service, userId, period)).toEqual({ data: [], error: true });
    });
    it("accepts the inclusive KST period start and signed integer penalties exactly", async () => {
        const rows = [
            { ...xp(1), xp_amount: 2_147_483_647, created_at: period.fromIso },
            { ...xp(2), xp_amount: -2_147_483_648, created_at: period.fromIso },
        ];
        const result = await readFreshXpHistory(fixture(rows).service, userId, period);
        expect(result.error).toBe(false);
        expect(result.data.reduce((sum, row) => sum + row.xp_amount, 0)).toBe(-1);
    });
    it("rejects duplicated XP IDs across pages", async () => {
        const rows = [...Array.from({ length: 200 }, (_, index) => xp(index)), xp(0)];
        expect(await readFreshXpHistory(fixture(rows).service, userId, period)).toEqual({ data: [], error: true });
    });
    it("returns a successful zero summary only for a successful empty query", async () => {
        expect(await readFreshXpHistory(fixture([]).service, userId, period)).toEqual({ data: [], error: false });
        expect(summarizeFreshXp([], period).today).toBe(0);
        expect(summarizeFreshXp([], period).weekly).toHaveLength(7);
        expect(await readFreshXpHistory(fixture([], { code: "42501" }).service, userId, period)).toEqual({ data: [], error: true });
    });
});
