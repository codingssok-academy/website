import { usesHashedStudentAccessCodes } from "@/lib/student-access-codes";

const LEGACY_FEEDBACK_DB_ID = "3279bd0e-91c9-802f-b0bf-e8336861f74c";
const NOTION_DATABASE_ID = /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

export interface NotionFeedbackConnection {
    apiKey: string;
    databaseId: string;
}

// Server-side only. Fresh mode must never implicitly inherit legacy Notion access.
export function resolveNotionFeedbackConnection(): NotionFeedbackConnection | null {
    if (usesHashedStudentAccessCodes()) {
        const apiKey = process.env.GROWTH_NOTION_API_KEY?.trim() || "";
        const databaseId = process.env.GROWTH_NOTION_FEEDBACK_DB_ID?.trim() || "";
        if (!apiKey || !NOTION_DATABASE_ID.test(databaseId)) return null;
        return { apiKey, databaseId };
    }

    const apiKey = process.env.NOTION_API_KEY || "";
    if (!apiKey) return null;
    return {
        apiKey,
        databaseId: process.env.NOTION_FEEDBACK_DB_ID || LEGACY_FEEDBACK_DB_ID,
    };
}

export const FRESH_FEEDBACK_NOT_CONFIGURED_MESSAGE =
    "수업 피드백 연결을 준비 중입니다. 성장·출석 현황은 아래 ‘현황’ 메뉴에서 확인해주세요.";
