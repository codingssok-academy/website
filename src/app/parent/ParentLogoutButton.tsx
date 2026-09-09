"use client";

import { useState } from "react";
import { clearParentClientAuth } from "@/lib/parent-client-auth";

export default function ParentLogoutButton({ onStart, onComplete }: { onStart: () => void; onComplete: () => void }) {
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    async function logout() {
        setBusy(true);
        setFailed(false);
        onStart();
        clearParentClientAuth();
        try {
            const response = await fetch("/api/parent/session", { method: "DELETE", credentials: "same-origin", cache: "no-store" });
            if (!response.ok || !(await response.json()).success) throw new Error("logout failed");
            onComplete();
        } catch {
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }
    return <div>
        <button type="button" onClick={() => void logout()} disabled={busy}
            style={{ minHeight: 44, padding: "8px 12px", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap" }}>
            {busy ? "로그아웃 중…" : failed ? "로그아웃 재시도" : "로그아웃"}
        </button>
        {failed && <p role="alert" className="text-sm text-red-700">로그아웃을 완료하지 못했습니다. 다시 시도해주세요.</p>}
    </div>;
}
