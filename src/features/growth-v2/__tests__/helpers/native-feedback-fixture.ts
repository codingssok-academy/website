export const nativeFeedbackStudent = {
    id: "11111111-1111-4111-8111-111111111111", name: "가짜학생", status: "active",
    auth_user_id: null, school: null, grade: null, class: null,
    updated_at: "2026-09-01T00:00:00Z",
};
export const nativeOtherStudentId = "22222222-2222-4222-8222-222222222222";
export const nativeFeedbackId = "33333333-3333-4333-8333-333333333333";

export function nativeFeedbackRow(patch: Record<string, unknown> = {}) {
    return {
        id: nativeFeedbackId, student_id: nativeFeedbackStudent.id, period_month: "2026-09-01", class_snapshot: "가짜 프로젝트반",
        learned_concepts: "가짜 반복문 수업", strengths: "가짜 문제를 끝까지 해결했어요.", next_goal: "가짜 다음 프로젝트",
        lesson_summary: "가짜 수업 요약", parent_message: "가짜 학부모 안내", status: "published",
        published_at: "2026-09-09T03:00:00Z", updated_at: "2026-09-09T03:00:00Z", ...patch,
    };
}
