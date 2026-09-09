import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { usesHashedStudentAccessCodes, verifyHashedStudentAccessCode } from "@/lib/student-access-codes";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Verify a number already known to the administrator. Never issue/reissue, set a
// parent login cookie, return a saved secret, or change any student information.
export async function POST(request: NextRequest) {
    try {
        const client = await createClient();
        const { data: { user }, error } = await client.auth.getUser();
        if (error || !user) return json({ success: false, error: "관리자 로그인이 필요합니다." }, 401);
        const { data: profile, error: profileError } = await client.from("profiles")
            .select("role,approval_status").eq("id", user.id).maybeSingle();
        if (profileError || profile?.role !== "admin" || profile?.approval_status !== "approved") {
            return json({ success: false, error: "승인된 관리자만 인증번호를 확인할 수 있습니다." }, 403);
        }
        const body = await request.json().catch(() => null);
        const name = typeof body?.name === "string" ? body.name.trim().replace(/\s+/g, "") : "";
        const code = typeof body?.code === "string" ? body.code : "";
        const studentId = typeof body?.studentId === "string" ? body.studentId : "";
        if (!/^[0-9]{5}$/.test(code) || name.length < 2 || name.length > 60
            || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId)) {
            return json({ success: false, error: "학생 정보와 인증번호 5자리를 확인해주세요." }, 400);
        }
        const admin = usesHashedStudentAccessCodes() ? createAdminClient() : null;
        if (!admin) return json({ success: false, error: "번호 확인 연결을 사용할 수 없습니다. 잠시 후 다시 시도해주세요." }, 503);
        const matches = await verifyHashedStudentAccessCode(admin, { studentName: name, purpose: "parent_access", code });
        if (!matches.some(student => student.studentId === studentId && student.status === "active")) {
            return json({ success: false, error: "현재 인증번호와 일치하지 않습니다. 번호를 확인하거나 재발급해주세요." }, 400);
        }
        return json({ success: true, verified: true });
    } catch {
        return json({ success: false, error: "번호를 확인하지 못했습니다. 기존 번호는 변경되지 않았습니다." }, 500);
    }
}
