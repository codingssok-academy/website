import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient as createUserClient } from "@/lib/supabase/server";
import { PARENT_SESSION_COOKIE, verifyParentSessionToken } from "@/lib/parent-session";
import { resolveFreshDashboardStudent, type FreshDashboardStudent } from "./fresh-dashboard";
import { NativeFeedbackError, readNativeParentFeedback } from "./native-feedback";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function nativeParentFeedbackResponse(req: NextRequest, name: string) {
    let service: ReturnType<typeof createAdminClient>;
    let student: FreshDashboardStudent | null;
    const session = verifyParentSessionToken(req.cookies.get(PARENT_SESSION_COOKIE)?.value);
    try {
        service = createAdminClient();
        if (!service) throw new Error();
        student = await resolveFreshDashboardStudent(service, session, name, createUserClient);
    } catch {
        return json({ code: "FEEDBACK_AUTH_UNAVAILABLE", error: "자녀 정보를 확인하지 못했습니다. 잠시 후 다시 시도해주세요." }, 503);
    }
    if (!service || !student || student.status !== "active") return json({ error: "학부모 인증이 필요합니다." }, 403);

    try {
        const feedbacks = await readNativeParentFeedback(service, student);
        // Recheck active status, parent bindings and staff scope before release.
        const currentStudent = await resolveFreshDashboardStudent(service, session, name, createUserClient);
        if (!currentStudent || currentStudent.id !== student.id || currentStudent.status !== "active") {
            return json({ error: "학부모 인증이 필요합니다." }, 403);
        }
        return json({
            found: feedbacks.length > 0, source: "native-growth", studentName: student.name,
            totalFeedbacks: feedbacks.length, feedbacks,
            ...(feedbacks.length === 0 ? { message: "아직 공개된 수업 피드백이 없습니다." } : {}),
        });
    } catch (error) {
        if (error instanceof NativeFeedbackError) {
            if (error.reason === "changed") return json({ code: "FEEDBACK_CHANGED", error: "피드백 공개 상태가 변경되었습니다. 새로고침해주세요." }, 409);
            if (error.reason === "limit") return json({ code: "FEEDBACK_LIMIT", error: "공개된 기록이 많아 한 번에 표시하지 못했습니다. 선생님께 문의해주세요." }, 503);
            if (error.reason === "invalid") return json({ code: "FEEDBACK_INVALID", error: "피드백 형식을 확인해야 합니다. 선생님께 문의해주세요." }, 502);
        }
        return json({ code: "FEEDBACK_UNAVAILABLE", error: "수업 피드백을 불러오지 못했습니다. 잠시 후 다시 시도해주세요." }, 503);
    }
}
