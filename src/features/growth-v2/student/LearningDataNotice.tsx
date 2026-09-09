import type { ReactNode } from "react";

export interface LearningLoadState {
    loading: boolean;
    error: string | null;
    hasLoaded: boolean;
    refresh: () => Promise<void>;
}

function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
    return <div role={error ? "alert" : "status"} style={{ margin: "10px 16px", padding: "10px 14px", border: `1px solid ${error ? "#fcd34d" : "#dbeafe"}`, background: error ? "#fffbeb" : "#eff6ff", color: error ? "#92400e" : "#334155", borderRadius: 12, fontSize: 12, lineHeight: 1.6, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, position: "relative", zIndex: 10 }}>{children}</div>;
}

function RetryButton({ label, onClick, disabled }: { label: string; onClick: () => Promise<void>; disabled: boolean }) {
    return <button type="button" disabled={disabled} onClick={() => void onClick()} aria-label={`${label} 다시 시도`} style={{ minHeight: 44, padding: "6px 12px", border: "1px solid #cbd5e1", background: "#fff", color: "#1d4ed8", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>다시 시도</button>;
}

export function LearningDataNotice({ label = "학습 XP", loading, error, hasLoaded, refresh }: LearningLoadState & { label?: string }) {
    if (loading || (!hasLoaded && !error)) return <Notice>{label} 정보를 확인하고 있습니다.</Notice>;
    if (!error) return null;
    return (
        <Notice error>
            <span>{label} 정보를 불러오지 못했습니다. {hasLoaded ? "이전에 확인한 기록을 보여드리고 있습니다." : "기록이 0이라는 뜻은 아닙니다."}</span>
            <RetryButton label={label} onClick={refresh} disabled={loading} />
        </Notice>
    );
}

export function LoginLearningPointsNotice({ loading, error, checked, retry }: { loading: boolean; error: string | null; checked: boolean; retry: () => Promise<void> }) {
    return (
        <Notice error={!!error}>
            <span>로그인 학습 포인트: {loading ? "저장 확인 중" : error ? "저장을 확인하지 못했습니다." : checked ? "오늘 기록 확인 완료" : "확인 대기"} · 실제 수업의 월별 출석과는 별개입니다.</span>
            {error && <RetryButton label="로그인 학습 포인트" onClick={retry} disabled={loading} />}
        </Notice>
    );
}
