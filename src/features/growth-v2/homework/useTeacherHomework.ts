"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { homeworkJson, homeworkRequest, parseHomeworkPage, type HomeworkItem, type HomeworkPage } from "./homework-client";

interface StudentOption { id: string; name: string; }
const empty: HomeworkPage = { homeworks: [], pendingCount: 0, freshMode: false, truncated: false, nextOffset: null };

export function useTeacherHomework() {
    const [auth, setAuth] = useState({ id: "", loading: true, error: "" });
    const [authAttempt, setAuthAttempt] = useState(0);
    const [roster, setRoster] = useState({ owner: "", students: [] as StudentOption[], loading: true, error: "" });
    const [rosterAttempt, setRosterAttempt] = useState(0);
    const [selection, setSelection] = useState({ owner: "", id: "" });
    const principal = auth.id;
    const activeStudent = selection.owner === principal ? selection.id : "";
    const students = roster.owner === principal ? roster.students : [];
    const selected = students.find(student => student.id === activeStudent);
    const owner = `${principal}:${activeStudent}`;
    const ownerRef = useRef(owner);
    const sequence = useRef(0);
    const mutation = useRef<symbol | null>(null);
    const [state, setState] = useState({ owner, page: empty, loading: true, loaded: false, error: "", actionError: "", completing: "", creating: false, toast: "" });

    useEffect(() => {
        let cancelled = false;
        let authChanged = false;
        const sb = createClient();
        const { data: { subscription } } = sb.auth.onAuthStateChange((_event: AuthChangeEvent, session: Session | null) => {
            authChanged = true;
            if (!cancelled) setAuth({ id: session?.user.id || "", loading: false, error: session?.user ? "" : "교사 로그인 후 숙제를 확인해주세요." });
        });
        void sb.auth.getUser().then(({ data, error }: { data: { user: User | null }; error: unknown }) => {
            if (cancelled || authChanged) return;
            setAuth({ id: !error && data.user ? data.user.id : "", loading: false, error: error || !data.user ? "교사 로그인을 확인하지 못했습니다. 다시 시도해주세요." : "" });
        }).catch(() => {
            if (!cancelled && !authChanged) setAuth({ id: "", loading: false, error: "교사 로그인을 확인하지 못했습니다. 다시 시도해주세요." });
        });
        return () => { cancelled = true; subscription.unsubscribe(); };
    }, [authAttempt]);

    useEffect(() => {
        let cancelled = false;
        if (!principal) return;
        void (async () => {
            await Promise.resolve();
            if (cancelled) return;
            setRoster({ owner: principal, students: [], loading: true, error: "" });
            try {
                // Browser session and RLS determine the teacher's visible students.
                const { data, error } = await createClient().from("students").select("id,name,status").eq("status", "active").order("name").limit(501);
                if (error || !Array.isArray(data) || data.length > 500 || !data.every(row => typeof row.id === "string" && typeof row.name === "string" && row.status === "active")) throw new Error("학생 명부 확인 실패");
                if (!cancelled) setRoster({ owner: principal, students: data.map(row => ({ id: row.id, name: row.name })), loading: false, error: "" });
            } catch {
                if (!cancelled) setRoster({ owner: principal, students: [], loading: false, error: "학생 목록을 불러오지 못했습니다. 다시 시도해주세요." });
            }
        })();
        return () => { cancelled = true; };
    }, [principal, rosterAttempt]);

    const rosterReady = Boolean(principal) && roster.owner === principal && !roster.loading && !roster.error;
    const load = useCallback(async (offset = 0) => {
        if (!rosterReady || (activeStudent && !selected)) return;
        const request = ++sequence.current;
        setState(prev => ({ ...prev, owner, page: prev.owner === owner ? prev.page : empty, loading: true, loaded: prev.owner === owner && prev.loaded, error: "", actionError: "", toast: "", completing: prev.owner === owner ? prev.completing : "", creating: prev.owner === owner && prev.creating }));
        try {
            const params = new URLSearchParams({ expected_user_id: principal });
            if (activeStudent) params.set("student_id", activeStudent);
            if (selected) params.set("student_name", selected.name);
            if (offset) params.set("offset", String(offset));
            const page = parseHomeworkPage(await homeworkRequest(`/api/homework?${params}`));
            page.homeworks = page.homeworks.map(hw => ({ ...hw, source: "supabase", files: [] }));
            if (!page.freshMode && !offset) {
                const [notion, completed] = await Promise.all([
                    homeworkRequest(selected ? `/api/parent/v2/dashboard?name=${encodeURIComponent(selected.name)}&includeNotion=1&fresh=1` : "/api/homework/all-notion"),
                    homeworkRequest(selected ? `/api/homework/complete?student_name=${encodeURIComponent(selected.name)}` : "/api/homework/complete"),
                ]);
                const rows = selected ? notion.notionHomeworks : notion.homeworks;
                if (!Array.isArray(rows) || !Array.isArray(completed.refs)) throw new Error("기존 과제 조회 실패");
                const refs = new Set(completed.refs);
                const notionRows: HomeworkItem[] = rows.map(row => {
                    if (!row || typeof row.id !== "string" || typeof row.title !== "string") throw new Error("기존 과제 확인 실패");
                    return { id: row.id, source: "notion", student_name: row.student_name || selected?.name || "", title: row.title, description: row.description || null, due_date: null, status: refs.has(row.id) ? "completed" : "pending", assigned_at: row.date || "", completed_at: null, files: row.files || [] };
                });
                page.homeworks.push(...notionRows);
            }
            if (ownerRef.current !== owner || sequence.current !== request) return;
            setState(prev => ({ ...prev, owner, page: offset ? { ...page, homeworks: [...prev.page.homeworks, ...page.homeworks.filter(hw => !prev.page.homeworks.some(old => old.id === hw.id))] } : page, loading: false, loaded: true, error: "" }));
        } catch {
            if (ownerRef.current === owner && sequence.current === request) setState(prev => ({ ...prev, loading: false, error: "숙제를 불러오지 못했습니다. 다시 시도해주세요." }));
        }
    }, [rosterReady, activeStudent, selected, owner, principal]);

    useEffect(() => {
        let active = true;
        ownerRef.current = owner;
        mutation.current = null;
        queueMicrotask(() => { if (active) void load(); });
        return () => { active = false; ownerRef.current = ""; };
    }, [load, owner]);

    const markComplete = async (hw: HomeworkItem) => {
        if (mutation.current || !principal) return;
        const token = Symbol(hw.id);
        mutation.current = token;
        setState(prev => ({ ...prev, completing: hw.id, actionError: "", toast: "" }));
        try {
            const result = await homeworkRequest("/api/homework/complete", homeworkJson({ ref: hw.id, student_id: hw.student_id, student_name: hw.student_name, expected_user_id: principal }));
            if (result.success !== true) throw new Error("완료 확인 실패");
            if (ownerRef.current === owner && mutation.current === token) setState(prev => ({ ...prev, page: { ...prev.page, homeworks: prev.page.homeworks.map(row => row.id === hw.id ? { ...row, status: "completed", completed_at: new Date().toISOString() } : row) }, toast: `${hw.student_name} — “${hw.title}” 완료` }));
        } catch {
            if (ownerRef.current === owner && mutation.current === token) setState(prev => ({ ...prev, actionError: "완료 처리에 실패했습니다. 완료 버튼으로 다시 시도해주세요." }));
        } finally {
            if (mutation.current === token) {
                mutation.current = null;
                if (ownerRef.current === owner) setState(prev => ({ ...prev, completing: "" }));
            }
        }
    };

    const create = async (draft: { student_id: string; title: string; description: string; due_date: string }) => {
        if (mutation.current || !principal) return false;
        const student = students.find(row => row.id === draft.student_id);
        if (!student) return false;
        const token = Symbol("create");
        mutation.current = token;
        setState(prev => ({ ...prev, creating: true, actionError: "", toast: "" }));
        try {
            const result = await homeworkRequest("/api/homework", homeworkJson({ ...draft, student_name: student.name, content_type: "text", due_date: draft.due_date || null, expected_user_id: principal }));
            if (!result.homework || typeof result.homework !== "object" || !("id" in result.homework)) throw new Error("출제 확인 실패");
            if (ownerRef.current !== owner || mutation.current !== token) return false;
            await load();
            if (ownerRef.current !== owner || mutation.current !== token) return false;
            setState(prev => ({ ...prev, toast: `${student.name} 학생에게 숙제를 출제했습니다.` }));
            return true;
        } catch {
            if (ownerRef.current === owner && mutation.current === token) setState(prev => ({ ...prev, actionError: "숙제를 출제하지 못했습니다. 입력 내용을 확인하고 다시 시도해주세요." }));
            return false;
        } finally {
            if (mutation.current === token) {
                mutation.current = null;
                if (ownerRef.current === owner) setState(prev => ({ ...prev, creating: false }));
            }
        }
    };

    const visible = state.owner === owner ? state : { owner, page: empty, loading: true, loaded: false, error: "", actionError: "", completing: "", creating: false, toast: "" };
    return { ...visible, students, activeStudent, activeName: selected?.name || "", rosterReady, studentsLoading: auth.loading || (Boolean(principal) && (roster.owner !== principal || roster.loading)), studentsError: auth.error || (roster.owner === principal ? roster.error : ""), retryStudents: () => auth.error ? setAuthAttempt(value => value + 1) : setRosterAttempt(value => value + 1), selectStudent: (id: string) => setSelection({ owner: principal, id }), load, markComplete, create, principal };
}
