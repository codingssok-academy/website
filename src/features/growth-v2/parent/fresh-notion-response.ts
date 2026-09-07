import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient as createUserClient } from "@/lib/supabase/server";
import { PARENT_SESSION_COOKIE, verifyParentSessionToken } from "@/lib/parent-session";
import { resolveFreshDashboardStudent, type FreshDashboardStudent } from "./fresh-dashboard";
import { FRESH_FEEDBACK_NOT_CONFIGURED_MESSAGE, resolveNotionFeedbackConnection } from "./notion-feedback-config";
import { FreshNotionFeedbackError, readFreshNotionFeedback } from "./fresh-notion-feedback";
import { feedbackPdfLink, isFeedbackPdf, isFeedbackUuid } from "./feedback-pdf-link";

function json(body: unknown, status = 200) {
    return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function freshNotionFeedbackResponse(req: NextRequest, name: string) {
    let student: FreshDashboardStudent | null;
    try {
        const service = createAdminClient();
        if (!service) throw new Error("fresh authorization is unavailable");
        const session = verifyParentSessionToken(req.cookies.get(PARENT_SESSION_COOKIE)?.value);
        student = await resolveFreshDashboardStudent(service, session, name, createUserClient);
    } catch {
        return json({ code: "FEEDBACK_AUTH_UNAVAILABLE", error: "자녀 정보를 확인하지 못했습니다. 잠시 후 다시 시도해주세요." }, 503);
    }
    if (!student) return json({ error: "학부모 인증이 필요합니다." }, 403);

    const connection = resolveNotionFeedbackConnection();
    if (!connection) return json({ code: "FEEDBACK_NOT_CONFIGURED", error: FRESH_FEEDBACK_NOT_CONFIGURED_MESSAGE }, 503);

    try {
        const feedbacks = await readFreshNotionFeedback(student, connection);
        return json({
            found: feedbacks.length > 0,
            studentName: student.name,
            totalFeedbacks: feedbacks.length,
            feedbacks: feedbacks.map(feedback => ({
                ...feedback,
                files: feedback.files.map(file => {
                    if (!isFeedbackPdf(file)) return { name: file.name, url: file.url, type: file.type };
                    const url = file.blockId && isFeedbackUuid(file.blockId) && isFeedbackUuid(feedback.id)
                        ? feedbackPdfLink(student.name, feedback.id, file.blockId) : "";
                    return { name: file.name, type: "pdf", url, previewUrl: url };
                }),
            })),
            ...(feedbacks.length === 0 ? { message: "아직 공개된 수업 피드백이 없습니다." } : {}),
        });
    } catch (error) {
        if (error instanceof FreshNotionFeedbackError) {
            if (error.reason === "changed") return json({ code: "FEEDBACK_CHANGED", error: "피드백 공개 상태가 변경되었습니다. 새로고침해주세요." }, 409);
            if (error.reason === "timeout") return json({ code: "FEEDBACK_TIMEOUT", error: "피드백을 불러오는 데 시간이 걸리고 있습니다. 잠시 후 다시 시도해주세요." }, 504);
            if (error.reason === "invalid") return json({ code: "FEEDBACK_INVALID", error: "피드백 형식을 확인해야 합니다. 선생님께 문의해주세요." }, 502);
        }
        return json({ code: "FEEDBACK_UNAVAILABLE", error: "수업 피드백을 불러오지 못했습니다. 잠시 후 다시 시도해주세요." }, 502);
    }
}
