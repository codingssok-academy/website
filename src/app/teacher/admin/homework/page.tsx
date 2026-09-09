"use client";

/**
 * 숙제 채점 — Notion 과제 + Supabase 숙제 통합
 * /teacher/admin/homework
 */

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTeacherHomework } from "@/features/growth-v2/homework/useTeacherHomework";
import { HomeworkCreateForm } from "@/features/growth-v2/homework/HomeworkCreateForm";

export default function HomeworkAdminPage() {
    const { page, loading, loaded, error, actionError, completing, creating, toast, students, studentsLoading, studentsError, retryStudents, rosterReady, activeStudent, activeName, selectStudent, load, markComplete, create, principal } = useTeacherHomework();
    const homeworks = page.homeworks;
    const [tab, setTab] = useState<"pending" | "completed">("pending");
    const pending = homeworks.filter(h => h.status !== "completed");
    const completed = homeworks.filter(h => h.status === "completed");
    const displayed = tab === "pending" ? pending : completed;

    return (
        <div style={{ maxWidth: 720, margin: "0 auto", padding: "24px 20px" }}>
            {/* Toast */}
            <AnimatePresence>
                {toast && (
                    <motion.div
                        initial={{ y: -40, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: -40, opacity: 0 }}
                        style={{
                            position: "fixed", top: 16, left: "50%", transform: "translateX(-50%)",
                            zIndex: 999, padding: "10px 20px", borderRadius: 12,
                            background: "#16a34a", color: "#fff", fontSize: 13, fontWeight: 700,
                            boxShadow: "0 4px 16px rgba(22,163,106,0.3)",
                        }}
                        role="status"
                    >{toast}</motion.div>
                )}
            </AnimatePresence>

            {/* Header */}
            <div style={{ marginBottom: 20 }}>
                <h1 style={{ fontSize: 22, fontWeight: 900, color: "#0f172a", margin: 0 }}>숙제 채점</h1>
                <p style={{ fontSize: 13, color: "#64748b", margin: "4px 0 0" }}>
                    학생을 선택하여 숙제를 출제하고 완료 여부를 확인하세요.
                </p>
            </div>

            {/* 학생 칩 목록 */}
            {studentsLoading ? (
                <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
                    {[0, 1, 2, 3, 4].map(i => (
                        <div key={i} style={{ width: 64, height: 36, borderRadius: 999, background: "#f1f5f9" }} />
                    ))}
                </div>
            ) : studentsError ? (
                <div role="alert" style={{ padding: 14, marginBottom: 20, background: "#fff7ed", color: "#9a3412", borderRadius: 12 }}>
                    {studentsError} <button onClick={retryStudents}>학생 목록 다시 시도</button>
                </div>
            ) : (
                <div style={{
                    display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap",
                    maxHeight: 120, overflowY: "auto",
                    padding: "4px 0",
                }}>
                    {/* 전체 보기 칩 */}
                    <motion.button
                        onClick={() => selectStudent("")}
                        whileTap={{ scale: 0.95 }}
                        style={{
                            padding: "8px 16px", borderRadius: 999, border: "none",
                            background: activeStudent === "" ? "#1a1a1a" : "#f5f5f5",
                            color: activeStudent === "" ? "#fff" : "#1a1a1a",
                            fontSize: 13, fontWeight: activeStudent === "" ? 700 : 500,
                            cursor: "pointer", fontFamily: "inherit",
                        }}
                    >
                        전체
                    </motion.button>
                    {students.map(student => {
                        const isActive = activeStudent === student.id;
                        return (
                            <motion.button
                                key={student.id}
                                onClick={() => selectStudent(student.id)}
                                whileTap={{ scale: 0.95 }}
                                style={{
                                    padding: "8px 16px", borderRadius: 999, border: "none",
                                    background: isActive ? "#2563eb" : "#f1f5f9",
                                    color: isActive ? "#fff" : "#334155",
                                    fontSize: 13, fontWeight: isActive ? 700 : 500,
                                    cursor: "pointer", fontFamily: "inherit",
                                    transition: "all 0.15s",
                                }}
                            >
                                {student.name}{students.filter(other => other.name === student.name).length > 1 ? ` · ${student.id.slice(-6)}` : ""}
                            </motion.button>
                        );
                    })}
                </div>
            )}

            {rosterReady && <HomeworkCreateForm key={principal} students={students} activeStudent={activeStudent} busy={creating || Boolean(completing)} enabled={loaded && !loading && !error} onCreate={create} />}
            {error && <div role="alert" style={{ padding: 14, marginBottom: 16, borderRadius: 12, color: "#9a3412", background: "#fff7ed", fontSize: 13 }}>
                {error} <button onClick={() => void load()} disabled={loading}>숙제 다시 시도</button>
            </div>}
            {actionError && <div role="alert" style={{ padding: 14, marginBottom: 16, borderRadius: 12, color: "#b91c1c", background: "#fef2f2", fontSize: 13 }}>{actionError}</div>}
            {page.truncated && <p style={{ fontSize: 12, color: "#64748b" }}>한 번에 50개까지 표시합니다. 아래에서 이전 숙제를 더 확인해주세요.</p>}

            {/* 현재 필터 표시 */}
            <div style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                padding: "10px 16px", borderRadius: 12,
                background: "#fafafa", border: "1px solid #e5e5e5",
                marginBottom: 16,
            }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: "#1a1a1a" }}>
                    {activeName || "전체 학생"}
                </span>
                <span style={{ fontSize: 12, color: "#a3a3a3" }}>
                    {loaded && !loading && !error ? `${homeworks.length}개 · 대기 ${pending.length}개${page.truncated ? " (표시된 숙제 기준)" : ""}` : "조회 확인 중"}
                </span>
            </div>

            {/* 탭 */}
            <div style={{ display: "flex", gap: 4, marginBottom: 16, background: "#f1f5f9", borderRadius: 12, padding: 4 }}>
                {([
                    { id: "pending" as const, label: `채점 대기${loaded && !error && !loading ? ` ${pending.length}` : ""}`, icon: "pending" },
                    { id: "completed" as const, label: `완료${loaded && !error && !loading ? ` ${completed.length}` : ""}`, icon: "check_circle" },
                ]).map(t => (
                    <button key={t.id} onClick={() => setTab(t.id)} style={{
                        flex: 1, padding: "10px 8px", borderRadius: 8, border: "none",
                        background: tab === t.id ? "#fff" : "transparent",
                        color: tab === t.id ? "#0f172a" : "#64748b",
                        fontSize: 13, fontWeight: tab === t.id ? 800 : 500, cursor: "pointer",
                        boxShadow: tab === t.id ? "0 1px 4px rgba(0,0,0,0.08)" : "none",
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
                        fontFamily: "inherit",
                    }}>
                        <span className="material-symbols-outlined" style={{ fontSize: 14, fontVariationSettings: "'FILL' 1" }}>{t.icon}</span>
                        {t.label}
                    </button>
                ))}
            </div>

            {/* 숙제 목록 */}
            {studentsError ? null : loading ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {[0, 1, 2].map(i => (
                        <div key={i} style={{ height: 90, borderRadius: 14, background: "#f1f5f9", animation: "pulse 1.5s infinite" }} />
                    ))}
                    <style>{`@keyframes pulse{0%,100%{opacity:.5}50%{opacity:.8}}`}</style>
                </div>
            ) : !loaded || error ? null : displayed.length === 0 ? (
                <div style={{ padding: 60, textAlign: "center", background: "#fff", borderRadius: 16, border: "2px dashed #e2e8f0" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 48, color: "#cbd5e1", display: "block", marginBottom: 12 }}>
                        {tab === "pending" ? "task_alt" : "assignment"}
                    </span>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "#94a3b8" }}>
                        {tab === "pending" ? `${activeName || "전체"} 학생의 대기 숙제 없음` : "완료된 숙제가 없습니다"}
                    </div>
                    {tab === "pending" && (
                        <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 8 }}>
                            {page.freshMode ? "위의 숙제 출제 입력란에서 새 숙제를 내주세요." : 'Notion 피드백에 "과제" 섹션이 있으면 자동으로 표시됩니다'}
                        </div>
                    )}
                </div>
            ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {displayed.map((hw, idx) => (
                        <motion.div
                            key={hw.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.03 }}
                            style={{
                                background: "#fff",
                                border: `1px solid ${hw.status === "completed" ? "#bbf7d0" : "#e2e8f0"}`,
                                borderRadius: 14, padding: "16px 18px",
                                borderLeft: `4px solid ${hw.source === "notion" ? "#3b82f6" : hw.status === "completed" ? "#22c55e" : "#f59e0b"}`,
                            }}
                        >
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                                        <span style={{
                                            padding: "1px 7px", borderRadius: 999, fontSize: 9, fontWeight: 700,
                                            background: hw.source === "notion" ? "#dbeafe" : "#f1f5f9",
                                            color: hw.source === "notion" ? "#2563eb" : "#64748b",
                                        }}>{hw.source === "notion" ? "Notion 과제" : "직접출제"}</span>
                                    </div>
                                    <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a", marginBottom: 4 }}>
                                        {hw.title}
                                    </div>
                                    <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>{hw.student_name}{hw.due_date ? ` · 기한 ${hw.due_date}` : ""}{hw.status === "overdue" ? " · 기한 지남" : ""}</div>
                                    {hw.description && (
                                        <div style={{
                                            fontSize: 12, color: "#64748b", lineHeight: 1.6, marginBottom: 6,
                                            background: "#f8fafc", borderRadius: 8, padding: "8px 10px",
                                        }}>
                                            {hw.description.length > 200 ? hw.description.slice(0, 200) + "..." : hw.description}
                                        </div>
                                    )}
                                    {hw.files && hw.files.length > 0 && (
                                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                                            {hw.files.map((f, i) => (
                                                <a key={i} href={f.url} target="_blank" rel="noopener noreferrer"
                                                    style={{
                                                        display: "flex", alignItems: "center", gap: 3,
                                                        padding: "3px 8px", borderRadius: 6,
                                                        background: "#f5f3ff", color: "#7c3aed",
                                                        fontSize: 11, fontWeight: 600, textDecoration: "none",
                                                    }}>
                                                    <span className="material-symbols-outlined" style={{ fontSize: 12 }}>
                                                        {f.type === "pdf" ? "picture_as_pdf" : f.type === "image" ? "image" : "attach_file"}
                                                    </span>
                                                    {f.name}
                                                </a>
                                            ))}
                                        </div>
                                    )}
                                    <div style={{ fontSize: 11, color: "#94a3b8" }}>
                                        {hw.assigned_at?.slice(0, 10)}
                                        {hw.status === "completed" && hw.completed_at && ` · 완료: ${hw.completed_at.slice(0, 10)}`}
                                    </div>
                                </div>

                                {hw.status !== "completed" ? (
                                    <motion.button
                                        onClick={() => markComplete(hw)}
                                        disabled={Boolean(completing) || creating}
                                        aria-label={`${hw.title} 완료${completing === hw.id ? " 처리 중" : ""}`}
                                        whileTap={{ scale: 0.95 }}
                                        style={{
                                            padding: "10px 20px", borderRadius: 10, border: "none",
                                            background: completing === hw.id ? "#d1d5db" : "linear-gradient(135deg, #22c55e, #16a34a)",
                                            color: "#fff", fontSize: 13, fontWeight: 800,
                                            cursor: completing === hw.id ? "wait" : "pointer",
                                            display: "flex", alignItems: "center", gap: 4,
                                            boxShadow: "0 2px 8px rgba(34,197,94,0.3)",
                                            fontFamily: "inherit", flexShrink: 0,
                                        }}
                                    >
                                        <span className="material-symbols-outlined" style={{ fontSize: 18, fontVariationSettings: "'FILL' 1" }}>
                                            {completing === hw.id ? "hourglass_empty" : "check"}
                                        </span>
                                        {completing === hw.id ? "처리 중" : "완료"}
                                    </motion.button>
                                ) : (
                                    <span style={{
                                        padding: "8px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700,
                                        background: "#dcfce7", color: "#166534",
                                        display: "flex", alignItems: "center", gap: 3, flexShrink: 0,
                                    }}>
                                        <span className="material-symbols-outlined" style={{ fontSize: 14, fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                                        완료
                                    </span>
                                )}
                            </div>
                        </motion.div>
                    ))}
                </div>
            )}
            {!loading && !error && page.nextOffset !== null && <button onClick={() => void load(page.nextOffset!)} disabled={Boolean(completing) || creating} style={{ marginTop: 20 }}>이전 숙제 더 보기</button>}
        </div>
    );
}
