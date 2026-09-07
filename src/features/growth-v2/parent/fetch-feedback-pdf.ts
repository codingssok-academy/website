export const MAX_FEEDBACK_PDF_BYTES = 4 * 1024 * 1024;
export class FeedbackPdfError extends Error {
    constructor(public readonly reason: "host" | "type" | "size" | "timeout" | "upstream") {
        super("PDF could not be verified");
    }
}

export function isAllowedNotionPdfUrl(value: string) {
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
        // Exact provider hosts; do not accept arbitrary AWS buckets or suffix lookalikes.
        return (url.hostname === "s3.us-west-2.amazonaws.com"
            && url.pathname.startsWith("/secure.notion-static.com/"))
            || url.hostname === "prod-files-secure.s3.us-west-2.amazonaws.com";
    } catch { return false; }
}

// Only call with a URL obtained from the authorized page, never from request input.
export async function fetchFeedbackPdf(url: string): Promise<Uint8Array> {
    if (!isAllowedNotionPdfUrl(url)) throw new FeedbackPdfError("host");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
        const response = await fetch(url, {
            redirect: "error", cache: "no-store", credentials: "omit", signal: controller.signal,
            headers: { Accept: "application/pdf", "Accept-Encoding": "identity" },
        });
        if (response.status !== 200) throw new FeedbackPdfError("upstream");
        if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/pdf") {
            throw new FeedbackPdfError("type");
        }
        const length = response.headers.get("content-length");
        if (length && (!/^\d+$/.test(length) || Number(length) > MAX_FEEDBACK_PDF_BYTES)) throw new FeedbackPdfError("size");
        if (!response.body) throw new FeedbackPdfError("type");
        reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX_FEEDBACK_PDF_BYTES) throw new FeedbackPdfError("size");
            chunks.push(value);
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
        if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new FeedbackPdfError("type");
        return bytes;
    } catch (error) {
        if (error instanceof FeedbackPdfError) throw error;
        throw new FeedbackPdfError(controller.signal.aborted ? "timeout" : "upstream");
    } finally {
        clearTimeout(timer);
        controller.abort();
        try { await reader?.cancel(); } catch { /* Already closed/aborted. */ }
    }
}
