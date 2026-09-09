/**
 * XP 클라이언트 함수 — 서버 API 경유
 * 클라이언트에서 직접 Supabase를 조작하지 않고 /api/xp 를 통해 서버에서 검증 후 처리
 */
import { XP_PENALTIES } from './xp-engine';
import { trackMission } from './mission-tracker';

export interface XpResult {
    xp: number;
    level: number;
    levelUp: boolean;
    delta: number;
    duplicate: boolean;
}

/**
 * XP 지급 요청
 * @param actionType - XP_TABLE 키 (lesson_view, quiz_correct, unit_complete, code_run, attendance, challenge_complete)
 * @param itemId     - 유닛 ID, 퀴즈 ID, 챌린지 ID 등 중복 방지용 고유 식별자
 */
export async function awardXP(
    actionType: string,
    itemId: string,
): Promise<XpResult | undefined> {
    try {
        const res = await fetch('/api/xp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'award', type: actionType, item_id: itemId }),
        });

        if (!res.ok) return undefined;

        const data: XpResult = await res.json();
        if (!data || !Number.isSafeInteger(data.xp) || data.xp < 0
            || !Number.isSafeInteger(data.level) || data.level < 1
            || !Number.isSafeInteger(data.delta) || data.delta < 0
            || typeof data.levelUp !== 'boolean' || typeof data.duplicate !== 'boolean') return undefined;

        if (typeof window !== 'undefined' && (data.delta ?? 0) > 0 && !data.duplicate) {
            window.dispatchEvent(new CustomEvent('xp-earned', { detail: { amount: data.delta } }));
        }

        return data;
    } catch {
        return undefined;
    }
}

export async function deductXP(
    _userId: string,
    _amount: number,
    reason: string,
): Promise<{ xp: number; level: number }> {
    try {
        const type = findPenaltyKey(_amount) || 'wrong_answer';
        const res = await fetch('/api/xp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'deduct', type, reason }),
        });
        if (!res.ok) return { xp: 0, level: 1 };
        return await res.json();
    } catch {
        return { xp: 0, level: 1 };
    }
}

export async function checkAttendance(_userId: string) {
    void _userId; // Identity comes from the server session, not this compatibility argument.
    // Login activity XP is separate from teacher-maintained monthly attendance.
    // The API selects the authenticated student; never write protected tables here.
    const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const result = await awardXP('attendance', `attendance:${today}`);
    if (!result) throw new Error('로그인 학습 포인트 저장을 확인하지 못했습니다.');
    if (!result.duplicate) trackMission('login');
    return { alreadyChecked: result.duplicate, ...result };
}

/** Reverse-lookup XP_PENALTIES key from amount */
function findPenaltyKey(amount: number): string | undefined {
    for (const [key, val] of Object.entries(XP_PENALTIES)) {
        if (val === amount) return key;
    }
    return undefined;
}
