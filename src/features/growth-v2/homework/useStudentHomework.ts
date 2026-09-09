"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { homeworkJson, homeworkRequest, parseHomeworkPage, type HomeworkPage } from "./homework-client";

interface StudentIdentity { id: string; studentId?: string; name?: string; }
const empty: HomeworkPage = { homeworks: [], pendingCount: 0, freshMode: false, truncated: false, nextOffset: null };

export function useStudentHomework(user: StudentIdentity | null, pendingOnly = false) {
    const userId = user?.id;
    const studentId = user?.studentId;
    const name = user?.name;
    const owner = `${userId || ""}:${studentId || ""}:${pendingOnly}`;
    const currentOwner = useRef(owner);
    const sequence = useRef(0);
    const completion = useRef<symbol | null>(null);
    const [state, setState] = useState({ owner, page: empty, loading: true, loaded: false, error: "", actionError: "", completing: "" });

    const load = useCallback(async (offset = 0) => {
        const request = ++sequence.current;
        if (!userId) {
            setState({ owner, page: empty, loading: false, loaded: false, error: "로그인 후 숙제를 확인해주세요.", actionError: "", completing: "" });
            return;
        }
        setState(prev => ({ ...prev, owner, page: prev.owner === owner ? prev.page : empty, loading: true, error: "", loaded: prev.owner === owner && prev.loaded, actionError: prev.owner === owner ? prev.actionError : "", completing: prev.owner === owner ? prev.completing : "" }));
        try {
            const params = new URLSearchParams({ expected_user_id: userId });
            if (studentId) params.set("student_id", studentId);
            else params.set("user_id", userId);
            if (name) params.set("student_name", name);
            if (pendingOnly) params.set("pending", "true");
            if (offset) params.set("offset", String(offset));
            const page = parseHomeworkPage(await homeworkRequest(`/api/homework?${params}`));
            if (currentOwner.current !== owner || sequence.current !== request) return;
            setState(prev => ({ ...prev, owner, page: offset ? { ...page, homeworks: [...prev.page.homeworks, ...page.homeworks.filter(hw => !prev.page.homeworks.some(old => old.id === hw.id))] } : page, loading: false, loaded: true, error: "" }));
        } catch {
            if (currentOwner.current === owner && sequence.current === request) {
                setState(prev => ({ ...prev, loading: false, error: "숙제를 불러오지 못했습니다. 다시 시도해주세요." }));
            }
        }
    }, [userId, studentId, name, owner, pendingOnly]);

    useEffect(() => {
        let active = true;
        currentOwner.current = owner;
        completion.current = null;
        queueMicrotask(() => { if (active) void load(); });
        return () => { active = false; currentOwner.current = ""; };
    }, [load, owner]);

    const complete = useCallback(async (id: string) => {
        if (!userId || completion.current) return;
        completion.current = Symbol(id);
        const token = completion.current;
        setState(prev => ({ ...prev, completing: id, actionError: "" }));
        try {
            const result = await homeworkRequest("/api/homework", homeworkJson({ id, status: "completed", expected_user_id: userId }, "PATCH"));
            if (result.success !== true) throw new Error("완료 확인 실패");
            if (currentOwner.current === owner && completion.current === token) await load();
        } catch {
            if (currentOwner.current === owner && completion.current === token) setState(prev => ({ ...prev, actionError: "완료 처리에 실패했습니다. 숙제의 완료 버튼으로 다시 시도해주세요." }));
        } finally {
            if (completion.current === token) {
                completion.current = null;
                if (currentOwner.current === owner) setState(prev => ({ ...prev, completing: "" }));
            }
        }
    }, [load, owner, userId]);

    const visible = state.owner === owner ? state : { owner, page: empty, loading: true, loaded: false, error: "", actionError: "", completing: "" };
    return { ...visible, load, complete };
}
