"use client";

/**
 * 숙제 알림 배너 — 학생 대시보드 상단
 *
 * 미완료 숙제가 있으면 배너 표시.
 * 클릭 시 숙제 목록으로 이동.
 */

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { useStudentHomework } from "@/features/growth-v2/homework/useStudentHomework";

interface Props {
    userName?: string;
}

export default function HomeworkBanner({ userName }: Props) {
    const { user, loading: authLoading } = useAuth();
    const { page, owner, loading, error, load } = useStudentHomework(user ? { ...user, name: user.name || userName } : null, true);
    const [dismissedOwner, setDismissedOwner] = useState("");
    const count = page.pendingCount;

    if (!user || authLoading || dismissedOwner === owner) return null;
    if (error) return <div role="alert" style={{ margin: "0 24px 16px", padding: 14, borderRadius: 12, background: "#fff7ed", color: "#9a3412", fontSize: 13 }}>
        숙제 알림을 불러오지 못했습니다. <button onClick={() => void load()}>다시 시도</button>{" "}
        <Link href="/dashboard/learning/homework">숙제 확인하기</Link>
    </div>;
    if (loading) return <div role="status" style={{ margin: "0 24px 16px", color: "#64748b", fontSize: 12 }}>숙제를 확인하는 중...</div>;
    if (count === 0) return null;

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ type: "spring", stiffness: 200, damping: 20 }}
                style={{
                    margin: "0 24px 16px",
                    padding: "14px 20px",
                    borderRadius: 14,
                    background: "linear-gradient(135deg, #fbbf24, #f59e0b)",
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    position: "relative",
                    zIndex: 10,
                    boxShadow: "0 4px 16px rgba(245,158,11,0.25)",
                }}
            >
                <span className="material-symbols-outlined" style={{
                    fontSize: 22, color: "#78350f",
                    fontVariationSettings: "'FILL' 1",
                }}>
                    assignment_late
                </span>
                <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: "#78350f" }}>
                        숙제 {count}개{page.truncated ? " 이상" : ""}가 있어요
                    </div>
                    <div style={{ fontSize: 11, color: "#92400e" }}>
                        마감 전에 완료해주세요
                    </div>
                </div>
                <Link
                    href="/dashboard/learning/homework"
                    style={{
                        padding: "8px 16px", borderRadius: 10,
                        background: "rgba(120,53,15,0.15)",
                        color: "#78350f", fontSize: 12, fontWeight: 800,
                        textDecoration: "none",
                    }}
                >
                    확인하기
                </Link>
                <button
                    onClick={() => setDismissedOwner(owner)}
                    aria-label="숙제 알림 닫기"
                    style={{
                        background: "transparent", border: "none",
                        color: "#92400e", cursor: "pointer", padding: 4,
                    }}
                >
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
                </button>
            </motion.div>
        </AnimatePresence>
    );
}
