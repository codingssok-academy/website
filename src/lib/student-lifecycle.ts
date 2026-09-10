import type { SupabaseClient } from "@supabase/supabase-js";
import { revokeHashedStudentAccessCode } from "@/lib/student-access-codes";

export class StudentLifecycleError extends Error {
    constructor(message: string, public status = 409) { super(message); }
}

type StudentIdentity = { id: string; auth_user_id?: string | null; profile_id?: string | null };

// Both administration screens use the same withdrawal operation. Preserve the
// identity links and learning history, so restoration must be an explicit choice.
export async function deactivateFreshStudent(
    admin: SupabaseClient, student: StudentIdentity, actorId?: string,
) {
    const profileIds = [...new Set([student.auth_user_id, student.profile_id].filter((id): id is string => Boolean(id)))];
    if (actorId && profileIds.includes(actorId)) {
        throw new StudentLifecycleError("The current admin account cannot be deactivated here.", 400);
    }
    if (profileIds.length) {
        const { data, error } = await admin.from("profiles").select("id,role").in("id", profileIds);
        if (error) throw new StudentLifecycleError("연결된 계정 권한을 확인하지 못했습니다.", 503);
        if ((data || []).some(profile => ["admin", "teacher"].includes(profile.role))) {
            throw new StudentLifecycleError("관리자와 교사 계정은 삭제할 수 없습니다.", 400);
        }
    }

    const { error } = await admin.from("students")
        .update({ status: "deactivated", updated_at: new Date().toISOString() }).eq("id", student.id);
    if (error) throw new StudentLifecycleError("학생 접근을 중단하지 못했습니다. 다시 시도해주세요.", 503);

    // Attempt every revocation even if one fails. Never report partial work as success.
    const results = await Promise.allSettled([
        revokeHashedStudentAccessCode(admin, { studentId: student.id, purpose: "parent_access" }),
        revokeHashedStudentAccessCode(admin, { studentId: student.id, purpose: "student_login" }),
        (async () => {
            const result = await admin.from("parent_student_links").update({ status: "inactive" }).eq("student_id", student.id);
            if (result.error) throw result.error;
        })(),
        ...(profileIds.length ? [(async () => {
            const result = await admin.from("profiles").update({ approval_status: "rejected" }).in("id", profileIds);
            if (result.error) throw result.error;
        })()] : []),
    ]);
    if (results.some(result => result.status === "rejected")) {
        throw new StudentLifecycleError("학생을 비활성화했지만 일부 접속 해제에 실패했습니다. 같은 학생의 삭제를 다시 실행해주세요. 기록은 보관되어 있습니다.", 503);
    }
}
