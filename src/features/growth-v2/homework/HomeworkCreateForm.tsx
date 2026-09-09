"use client";

import { useState, type CSSProperties, type FormEvent } from "react";

interface Draft { student_id: string; title: string; description: string; due_date: string; }
interface Props {
    students: { id: string; name: string }[];
    activeStudent: string;
    busy: boolean;
    enabled: boolean;
    onCreate: (draft: Draft) => Promise<boolean>;
}
const inputStyle: CSSProperties = { width: "100%", boxSizing: "border-box", border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px", font: "inherit", fontSize: 13, background: "#fff" };

export function HomeworkCreateForm({ students, activeStudent, busy, enabled, onCreate }: Props) {
    const [studentId, setStudentId] = useState("");
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [dueDate, setDueDate] = useState("");
    const selected = studentId || activeStudent;
    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy || !enabled || !students.some(student => student.id === selected) || !title.trim()) return;
        if (await onCreate({ student_id: selected, title: title.trim(), description: description.trim(), due_date: dueDate })) {
            setTitle(""); setDescription(""); setDueDate("");
        }
    };
    return <details style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, marginBottom: 20 }}>
        <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 700, color: "#0f172a" }}>숙제 출제</summary>
        <form onSubmit={submit} style={{ display: "grid", gap: 10, marginTop: 14 }}>
            <fieldset disabled={busy || !enabled} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10, minWidth: 0 }}>
                <label style={{ fontSize: 12 }}>학생
                    <select aria-label="출제할 학생" required value={selected} onChange={event => setStudentId(event.target.value)} style={inputStyle}>
                        <option value="">학생을 선택하세요</option>
                        {students.map(student => <option key={student.id} value={student.id}>{student.name}{students.filter(other => other.name === student.name).length > 1 ? ` · ${student.id.slice(-6)}` : ""}</option>)}
                    </select>
                </label>
                <label style={{ fontSize: 12 }}>제목<input aria-label="숙제 제목" required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} style={inputStyle} /></label>
                <label style={{ fontSize: 12 }}>설명<textarea aria-label="숙제 설명" maxLength={2000} rows={3} value={description} onChange={event => setDescription(event.target.value)} style={inputStyle} /></label>
                <label style={{ fontSize: 12 }}>기한 (선택)<input aria-label="숙제 기한" type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} style={inputStyle} /></label>
                <button type="submit" disabled={!selected || !title.trim()} style={{ padding: "10px 16px", border: 0, borderRadius: 9, background: "#2563eb", color: "#fff", fontWeight: 700, cursor: busy ? "wait" : "pointer" }}>{busy ? "처리 중..." : "숙제 출제하기"}</button>
            </fieldset>
            {students.length === 0 && <p style={{ fontSize: 12, color: "#64748b", margin: 0 }}>담당하는 활성 학생이 있어야 숙제를 출제할 수 있습니다.</p>}
        </form>
    </details>;
}
