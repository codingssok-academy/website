export const FEEDBACK_PDF_PATH = "/api/parent/feedback-pdf";
export const isFeedbackUuid = (value: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export function feedbackPdfLink(studentName: string, pageId: string, blockId: string) {
    return FEEDBACK_PDF_PATH + "?" + new URLSearchParams({ name: studentName, pageId, blockId });
}

export function isProtectedFeedbackPdfLink(value: string | undefined): value is string {
    if (!value?.startsWith(FEEDBACK_PDF_PATH + "?")) return false;
    try {
        const url = new URL(value, "https://feedback.invalid");
        return url.origin === "https://feedback.invalid" && url.pathname === FEEDBACK_PDF_PATH
            && isFeedbackUuid(url.searchParams.get("pageId") || "")
            && isFeedbackUuid(url.searchParams.get("blockId") || "")
            && Boolean(url.searchParams.get("name")) && !url.searchParams.has("url");
    } catch { return false; }
}

export function isFeedbackPdf(file: { type: string; name: string; url: string }) {
    if (file.type === "pdf" || /\.pdf$/i.test(file.name)) return true;
    try { return /\.pdf$/i.test(new URL(file.url).pathname); } catch { return false; }
}
