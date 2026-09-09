import { describe, expect, it } from "vitest";
import config from "../../../../next.config";

describe("built PDF route config header precedence", () => {
    it("places PDF-specific referrer and CSP headers after the general headers", async () => {
        const rules = await config.headers!();
        const generalIndex = rules.findIndex(rule => rule.source === "/(.*)");
        const pdfIndex = rules.findIndex(rule => rule.source === "/api/parent/feedback-pdf");
        expect(generalIndex).toBeGreaterThanOrEqual(0);
        expect(pdfIndex).toBeGreaterThan(generalIndex);
        const effective = Object.fromEntries([
            ...rules[generalIndex].headers, ...rules[pdfIndex].headers,
        ].map(header => [header.key.toLowerCase(), header.value]));
        expect(effective["referrer-policy"]).toBe("no-referrer");
        expect(effective["content-security-policy"]).toBe("default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
        expect(effective["x-frame-options"]).toBe("SAMEORIGIN");
        expect(effective["x-content-type-options"]).toBe("nosniff");
    });
    it("does not change other pages' general policy or add a broad PDF exception", async () => {
        const rules = await config.headers!();
        const general = rules.find(rule => rule.source === "/(.*)")!;
        expect(general.headers).toContainEqual({ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" });
        const strictRules = rules.filter(rule => rule.headers.some(header => header.key === "Referrer-Policy" && header.value === "no-referrer"));
        expect(strictRules.map(rule => rule.source)).toEqual([
            "/api/parent/feedback-pdf",
            "/api/growth-v2/course-materials",
        ]);
    });
});
