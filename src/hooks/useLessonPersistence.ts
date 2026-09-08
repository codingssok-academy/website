"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
    emptyLessonProgress,
    emptyLessonAnswer,
    lessonAnswerPath,
    lessonProgressPath,
    normalizeLessonAnswer,
    normalizeLessonProgress,
    type LessonAnswerSnapshot,
    type LessonSessionProgress,
} from "@/lib/python-core-learning";

export type PersistenceStatus = "idle" | "loading" | "saving" | "saved" | "local" | "error";

type StoredRow = { field_index?: number; answer_text?: string; updated_at?: string };

const storageKey = (path: string) => `codingssok_lesson_state_v2_${path}`;
const scopeKey = (userId: string | undefined, path: string) => JSON.stringify([userId ?? "guest", path]);

function readLocal<T>(path: string, normalize: (value: unknown) => T | null): T | null {
    try {
        const raw = localStorage.getItem(storageKey(path));
        return raw ? normalize(JSON.parse(raw)) : null;
    } catch {
        return null;
    }
}

function writeLocal(path: string, value: unknown): boolean {
    try {
        localStorage.setItem(storageKey(path), JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
}

async function readRemote<T>(path: string, userId: string, normalize: (value: unknown) => T | null): Promise<T | null> {
    const response = await fetch(`/api/answers?page_path=${encodeURIComponent(path)}&expected_user_id=${encodeURIComponent(userId)}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`답안 조회 실패 (${response.status})`);
    const payload = await response.json() as { answers?: StoredRow[] };
    const row = payload.answers?.find((item) => item.field_index === 0);
    if (!row?.answer_text) return null;
    const normalized = normalize(JSON.parse(row.answer_text));
    if (!normalized) return null;
    if (row.updated_at && typeof normalized === "object") {
        return { ...normalized, updatedAt: row.updated_at };
    }
    return normalized;
}

async function writeRemote(path: string, userId: string, value: unknown): Promise<void> {
    const response = await fetch("/api/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            page_path: path,
            expected_user_id: userId,
            answers: [{ field_index: 0, answer_text: JSON.stringify(value) }],
        }),
    });
    if (!response.ok) throw new Error(`답안 저장 실패 (${response.status})`);
}

export function useLessonAnswerPersistence({
    enabled,
    userId,
    courseId,
    unitId,
    pageId,
    answer,
    onRestore,
}: {
    enabled: boolean;
    userId?: string;
    courseId: string;
    unitId?: string;
    pageId?: string;
    answer: Omit<LessonAnswerSnapshot, "version" | "updatedAt">;
    onRestore: (answer: LessonAnswerSnapshot) => void;
}) {
    const path = useMemo(
        () => enabled && unitId && pageId ? lessonAnswerPath(courseId, unitId, pageId) : "",
        [courseId, enabled, pageId, unitId],
    );
    const [status, setStatus] = useState<PersistenceStatus>("idle");
    const [hydratedPath, setHydratedPath] = useState("");
    const scope = scopeKey(userId, path);
    useEffect(() => {
        if (!path) return;
        let cancelled = false;

        const hydrate = async () => {
            await Promise.resolve();
            if (cancelled) return;
            setStatus("loading");
            const local = readLocal(scope, normalizeLessonAnswer);
            let chosen = local;
            let remoteFailed = false;

            if (userId) {
                try {
                    const remote = await readRemote(path, userId, normalizeLessonAnswer);
                    if (remote && (!chosen || Date.parse(remote.updatedAt) >= Date.parse(chosen.updatedAt))) chosen = remote;
                } catch {
                    remoteFailed = true;
                }
            }

            if (cancelled) return;
            onRestore(chosen ?? emptyLessonAnswer());
            setHydratedPath(scope);
            setStatus(remoteFailed ? local ? "local" : "error" : userId ? "saved" : chosen ? "local" : "idle");
        };

        void hydrate();
        return () => { cancelled = true; };
    }, [onRestore, path, userId, scope]);

    useEffect(() => {
        if (!path || hydratedPath !== scope) return;
        let cancelled = false;
        const timer = setTimeout(async () => {
            const value: LessonAnswerSnapshot = { version: 1, ...answer, updatedAt: new Date().toISOString() };
            const localSaved = writeLocal(scope, value);
            setStatus("saving");
            if (!userId) {
                setStatus(localSaved ? "local" : "error");
                return;
            }
            try {
                await writeRemote(path, userId, value);
                if (!cancelled) setStatus("saved");
            } catch {
                if (!cancelled) setStatus(localSaved ? "local" : "error");
            }
        }, 650);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [answer, hydratedPath, path, userId, scope]);

    return { status };
}

export function useLessonSessionProgress({
    enabled,
    userId,
    courseId,
    unitId,
}: {
    enabled: boolean;
    userId?: string;
    courseId: string;
    unitId?: string;
}) {
    const path = useMemo(
        () => enabled && unitId ? lessonProgressPath(courseId, unitId) : "",
        [courseId, enabled, unitId],
    );
    const [progress, setProgress] = useState<LessonSessionProgress>(emptyLessonProgress);
    const [status, setStatus] = useState<PersistenceStatus>("idle");
    const [hydratedPath, setHydratedPath] = useState("");
    const scope = scopeKey(userId, path);

    useEffect(() => {
        if (!path) return;
        let cancelled = false;

        const hydrate = async () => {
            await Promise.resolve();
            if (cancelled) return;
            setStatus("loading");
            const local = readLocal(scope, normalizeLessonProgress);
            let chosen = local;
            let remoteFailed = false;
            if (userId) {
                try {
                    const remote = await readRemote(path, userId, normalizeLessonProgress);
                    if (remote && (!chosen || Date.parse(remote.updatedAt) >= Date.parse(chosen.updatedAt))) chosen = remote;
                } catch {
                    remoteFailed = true;
                }
            }
            if (cancelled) return;
            setProgress(chosen ?? emptyLessonProgress());
            setHydratedPath(scope);
            setStatus(remoteFailed ? local ? "local" : "error" : userId ? "saved" : chosen ? "local" : "idle");
        };

        void hydrate();
        return () => { cancelled = true; };
    }, [path, userId, scope]);

    useEffect(() => {
        if (!path || hydratedPath !== scope) return;
        let cancelled = false;
        const timer = setTimeout(async () => {
            const value = { ...progress, updatedAt: new Date().toISOString() };
            const localSaved = writeLocal(scope, value);
            setStatus("saving");
            if (!userId) {
                setStatus(localSaved ? "local" : "error");
                return;
            }
            try {
                await writeRemote(path, userId, value);
                if (!cancelled) setStatus("saved");
            } catch {
                if (!cancelled) setStatus(localSaved ? "local" : "error");
            }
        }, 650);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [hydratedPath, path, progress, userId, scope]);

    const markPageVisited = useCallback((pageId: string) => {
        setProgress((current) => current.visitedPageIds.includes(pageId) ? current : {
            ...current,
            visitedPageIds: [...current.visitedPageIds, pageId],
        });
    }, []);

    const markQuizCorrect = useCallback((pageId: string) => {
        setProgress((current) => current.correctQuizPageIds.includes(pageId) ? current : {
            ...current,
            correctQuizPageIds: [...current.correctQuizPageIds, pageId],
        });
    }, []);

    const markProblemSuccessful = useCallback((problemId: number) => {
        setProgress((current) => current.successfulProblemIds.includes(problemId) ? current : {
            ...current,
            successfulProblemIds: [...current.successfulProblemIds, problemId],
        });
    }, []);

    const setActivityCompleted = useCallback((pageId: string, completed: boolean) => {
        setProgress((current) => {
            const alreadyCompleted = current.completedActivityPageIds.includes(pageId);
            if (alreadyCompleted === completed) return current;
            return {
                ...current,
                completedActivityPageIds: completed
                    ? [...current.completedActivityPageIds, pageId]
                    : current.completedActivityPageIds.filter((id) => id !== pageId),
            };
        });
    }, []);

    return {
        progress: hydratedPath === scope ? progress : emptyLessonProgress(),
        status,
        ready: Boolean(path) && hydratedPath === scope,
        markPageVisited,
        markQuizCorrect,
        markProblemSuccessful,
        setActivityCompleted,
    };
}
