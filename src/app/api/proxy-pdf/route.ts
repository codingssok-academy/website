import { NextResponse } from "next/server";

// Retired: a URL alone cannot prove a parent's right to read a student's PDF.
// Kept as a tombstone so old/cached clients never trigger an anonymous fetch.
export async function GET() {
    return NextResponse.json(
        { error: "이전 PDF 미리보기 주소는 사용할 수 없습니다. 학부모 피드백 화면을 새로고침해주세요." },
        { status: 410, headers: {
            "Cache-Control": "private, no-store, max-age=0",
            "CDN-Cache-Control": "no-store",
            "Vercel-CDN-Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        } },
    );
}
