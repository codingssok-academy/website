import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchFeedbackPdf, isAllowedNotionPdfUrl, MAX_FEEDBACK_PDF_BYTES } from "../parent/fetch-feedback-pdf";

const pdfUrl = "https://s3.us-west-2.amazonaws.com/secure.notion-static.com/fake/file.pdf?fake-signature=unit-only";
const pdfBytes = new TextEncoder().encode("%PDF-1.7\n% Fake PDF response for unit checks only\n%%EOF");
const fetchMock = vi.fn();
function pdfResponse(bytes = pdfBytes, headers: Record<string, string> = {}) {
    return new Response(bytes, { headers: { "content-type": "application/pdf", ...headers } });
}

describe("protected PDF byte fetching", () => {
    beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal("fetch", fetchMock); });
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

    it.each([
        "http://s3.us-west-2.amazonaws.com/secure.notion-static.com/fake.pdf",
        "https://evilamazonaws.com/fake.pdf", "https://amazonaws.com.attacker.invalid/fake.pdf",
        "https://s3.us-west-2.amazonaws.com/another-bucket/fake.pdf",
        "https://prod-files-secure.s3.us-west-2.amazonaws.com.attacker.invalid/fake.pdf",
        "https://notion.so/fake.pdf", "https://127.0.0.1/fake.pdf", "https://[::1]/fake.pdf",
        "https://169.254.169.254/fake.pdf", "file:///private.pdf",
        "https://user:pass@s3.us-west-2.amazonaws.com/secure.notion-static.com/fake.pdf",
        "https://s3.us-west-2.amazonaws.com:8443/secure.notion-static.com/fake.pdf",
        "https://s3.us-west-2.amazonaws.com/secure.notion-static.com/fake.pdf#fragment",
    ])("rejects unapproved URL before fetch: %s", async url => {
        expect(isAllowedNotionPdfUrl(url)).toBe(false);
        await expect(fetchFeedbackPdf(url)).rejects.toMatchObject({ reason: "host" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("accepts bounded bytes with a PDF header and no credential forwarding or redirects", async () => {
        fetchMock.mockResolvedValueOnce(pdfResponse());
        expect(Array.from(await fetchFeedbackPdf(pdfUrl))).toEqual(Array.from(pdfBytes));
        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(pdfUrl); expect(options.redirect).toBe("error");
        expect(options.cache).toBe("no-store"); expect(options.credentials).toBe("omit");
        expect(options.headers).not.toHaveProperty("Authorization"); expect(options.headers).not.toHaveProperty("Cookie");
    });

    it.each(["text/html", "application/octet-stream", "image/svg+xml"])("rejects non-PDF MIME %s", async type => {
        fetchMock.mockResolvedValueOnce(pdfResponse(pdfBytes, { "content-type": type }));
        await expect(fetchFeedbackPdf(pdfUrl)).rejects.toMatchObject({ reason: "type" });
    });
    it("rejects HTML with a forged PDF MIME", async () => {
        fetchMock.mockResolvedValueOnce(pdfResponse(new TextEncoder().encode("<html>fake</html>")));
        await expect(fetchFeedbackPdf(pdfUrl)).rejects.toMatchObject({ reason: "type" });
    });
    it("rejects an oversized declared length without reading the whole file", async () => {
        fetchMock.mockResolvedValueOnce(pdfResponse(pdfBytes, { "content-length": String(MAX_FEEDBACK_PDF_BYTES + 1) }));
        await expect(fetchFeedbackPdf(pdfUrl)).rejects.toMatchObject({ reason: "size" });
    });
    it("limits actual streamed size even with a false Content-Length", async () => {
        fetchMock.mockResolvedValueOnce(pdfResponse(new Uint8Array(MAX_FEEDBACK_PDF_BYTES + 1), { "content-length": "5" }));
        await expect(fetchFeedbackPdf(pdfUrl)).rejects.toMatchObject({ reason: "size" });
    });
    it("never follows a redirect response", async () => {
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://127.0.0.1/private" } }));
        await expect(fetchFeedbackPdf(pdfUrl)).rejects.toMatchObject({ reason: "upstream" });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it("times out while streaming the body and clears the timer", async () => {
        vi.useFakeTimers();
        fetchMock.mockImplementationOnce(async (_url, options) => new Response(new ReadableStream({
            start(controller) { options.signal.addEventListener("abort", () => controller.error(new DOMException("fake timeout", "AbortError"))); },
        }), { headers: { "content-type": "application/pdf" } }));
        const assertion = expect(fetchFeedbackPdf(pdfUrl)).rejects.toMatchObject({ reason: "timeout" });
        await vi.advanceTimersByTimeAsync(8001); await assertion;
        expect(vi.getTimerCount()).toBe(0);
    });
});
