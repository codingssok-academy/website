import type { SupabaseClient } from "@supabase/supabase-js";

// Only call with the identity returned by server auth.getUser(). The database
// independently verifies the actor is an approved administrator.
export async function loadAdminParentCodeDisplay(admin: SupabaseClient, actor: unknown) {
    // Keep unverified schema-dependent behavior off during the guide-only rollout.
    if (process.env.PARENT_CODE_DISPLAY_ENABLED !== "true") {
        return {
            codes: new Map<string, string>(),
            warning: "인증번호는 발급 직후 확인할 수 있습니다. 화면을 닫거나 새로고침하기 전에 안내문을 복사해주세요. 저장된 번호 다시 보기는 아직 준비 중입니다.",
        };
    }
    if (!actor || typeof actor !== "object" || !("id" in actor) || typeof actor.id !== "string") {
        return { codes: new Map<string, string>(), warning: null };
    }
    const { data, error } = await admin.rpc("codingssok_admin_list_parent_code_display", {
        p_actor_id: actor.id,
    });
    if (error) {
        // Allow a code-first rollout without breaking existing issuance. Never
        // guess/recover a hash, read legacy DB codes, or reveal database errors.
        return {
            codes: new Map<string, string>(),
            warning: error.code === "PGRST202" || error.code === "42883"
                ? "인증번호 다시 보기 기능의 DB 설정이 아직 적용되지 않았습니다. 지금 발급한 번호와 안내문은 화면을 닫기 전에 복사해주세요."
                : "저장된 인증번호를 불러오지 못했습니다. 잠시 후 새로고침해주세요.",
        };
    }
    const codes = new Map<string, string>();
    for (const row of Array.isArray(data) ? data : []) {
        if (typeof row?.student_id === "string" && typeof row?.code === "string" && /^[0-9]{5}$/.test(row.code)) {
            codes.set(row.student_id, row.code);
        }
    }
    return { codes, warning: null };
}
