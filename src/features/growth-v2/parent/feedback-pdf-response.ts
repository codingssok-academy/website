import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient as createUserClient } from "@/lib/supabase/server";
import { PARENT_SESSION_COOKIE, verifyParentSessionToken } from "@/lib/parent-session";
import { usesHashedStudentAccessCodes } from "@/lib/student-access-codes";
import { rateLimit } from "@/lib/rate-limit";
import { resolveFreshDashboardStudent } from "./fresh-dashboard";
import { resolveNotionFeedbackConnection } from "./notion-feedback-config";
import { readFreshNotionFeedback, FreshNotionFeedbackError } from "./fresh-notion-feedback";
import { fetchFeedbackPdf, FeedbackPdfError } from "./fetch-feedback-pdf";
import { isFeedbackPdf, isFeedbackUuid } from "./feedback-pdf-link";

const privateHeaders = { "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers: privateHeaders });

export async function feedbackPdfResponse(req: NextRequest) {
    if (!usesHashedStudentAccessCodes()) return failure("보호된 PDF 미리보기 연결이 필요합니다.", 404);
    const params = req.nextUrl.searchParams;
    const name = params.get("name")?.trim() || "";
    const pageId = params.get("pageId") || "";
    const blockId = params.get("blockId") || "";
    if (params.has("url") || name.length < 2 || name.length > 20 || /[<>"';&\\]/.test(name)
        || !isFeedbackUuid(pageId) || !isFeedbackUuid(blockId)) return failure("파일 요청 정보를 확인해주세요.", 400);
    if (req.headers.get("sec-fetch-site") === "cross-site") return failure("홈페이지에서 다시 열어주세요.", 403);
    try {
        const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
        if (!(await rateLimit("parent-pdf:" + ip, { maxRequests: 20, windowMs: 60_000 })).success) {
            return failure("요청이 많습니다. 잠시 후 다시 열어주세요.", 429);
        }
        const service = createAdminClient();
        if (!service) return failure("자녀 정보를 확인하지 못했습니다.", 503);
        const session = verifyParentSessionToken(req.cookies.get(PARENT_SESSION_COOKIE)?.value);
        const student = await resolveFreshDashboardStudent(service, session, name, createUserClient);
        if (!student) return failure("학부모 인증이 필요합니다.", 403);
        const connection = resolveNotionFeedbackConnection();
        if (!connection) return failure("수업 피드백 연결을 준비 중입니다.", 503);
        const [feedback] = await readFreshNotionFeedback(student, connection, { pageId });
        const file = feedback?.files.find(item => item.blockId === blockId && isFeedbackPdf(item));
        if (!file) return failure("공개된 PDF를 찾을 수 없습니다.", 404);
        const bytes = await fetchFeedbackPdf(file.url);
        // Do not deliver buffered bytes if ownership/publication changed during download.
        const [current] = await readFreshNotionFeedback(student, connection, { pageId });
        const stillPublic = current?.files.some(item => item.blockId === blockId && isFeedbackPdf(item)
            && new URL(item.url).origin === new URL(file.url).origin && new URL(item.url).pathname === new URL(file.url).pathname);
        const activeStudent = await resolveFreshDashboardStudent(service, session, name, createUserClient);
        if (!stillPublic || activeStudent?.id !== student.id
            || (session && session.expiresAt <= Date.now())) return failure("공개 상태가 변경되었습니다. 다시 확인해주세요.", 409);
        return new NextResponse(Buffer.from(bytes), { headers: {
            ...privateHeaders, "Content-Type": "application/pdf", "Content-Length": String(bytes.byteLength),
            "Content-Disposition": "inline; filename=\"feedback.pdf\"",
            "X-Frame-Options": "SAMEORIGIN",
            "Content-Security-Policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
        } });
    } catch (error) {
        if (error instanceof FeedbackPdfError) {
            if (error.reason === "size") return failure("PDF는 4MB 이하만 미리 볼 수 있습니다.", 413);
            if (error.reason === "host") return failure("노션에 직접 올린 PDF만 미리 볼 수 있습니다.", 422);
            if (error.reason === "type") return failure("올바른 PDF 파일이 아닙니다.", 415);
            if (error.reason === "timeout") return failure("파일 응답이 늦습니다. 잠시 후 다시 열어주세요.", 504);
        }
        if (error instanceof FreshNotionFeedbackError && error.reason === "changed") return failure("공개 상태가 변경되었습니다. 다시 확인해주세요.", 409);
        return failure("PDF를 확인하지 못했습니다. 잠시 후 다시 열어주세요.", 502);
    }
}
