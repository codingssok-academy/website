"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle, CheckCircle, Database, Edit3, Network, Plus, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { useAdmin } from "./context";

type ParentCodeRow = {
    id: string;
    studentId: string | null;
    authUserId: string | null;
    name: string;
    code: string;
    codeIssued?: boolean;
    feedbackRows: number;
    issuedAt: string | null;
    school: string;
    grade: string;
    className: string;
    linked: boolean;
    source: "database" | "reference" | "inactive";
    studentStatus?: string;
};

type FormState = {
    name: string;
    pin: string;
    school: string;
    grade: string;
    className: string;
};

const EMPTY_FORM: FormState = { name: "", pin: "", school: "", grade: "", className: "" };
type ArchivedStudent = { id: string; name: string; school: string | null; grade: string | null; updated_at: string | null };

export default function ParentCodeAdminPage() {
    const { loading: studentsLoading } = useAdmin();
    const [rows, setRows] = useState<ParentCodeRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState("");
    const [search, setSearch] = useState("");
    const [form, setForm] = useState<FormState>(EMPTY_FORM);
    const [registrationChoice, setRegistrationChoice] = useState<{ body: Record<string, unknown>; students: ArchivedStudent[] } | null>(null);
    const [groupNames, setGroupNames] = useState("");
    const [groupPin, setGroupPin] = useState("");
    const [editingRow, setEditingRow] = useState<ParentCodeRow | null>(null);
    const [editForm, setEditForm] = useState<FormState>(EMPTY_FORM);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [canMutate, setCanMutate] = useState(false);
    const [secureMode, setSecureMode] = useState<boolean | null>(null);
    const [issuedCode, setIssuedCode] = useState<{ code: string; names: string[] } | null>(null);
    const [guideText, setGuideText] = useState("");
    const [displayWarning, setDisplayWarning] = useState("");
    const [guideTarget, setGuideTarget] = useState<ParentCodeRow | null>(null);
    const [knownCode, setKnownCode] = useState("");
    const [guideError, setGuideError] = useState("");
    const [checkingCode, setCheckingCode] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<ParentCodeRow | null>(null);
    const [deleteCompleted, setDeleteCompleted] = useState(false);
    const deletePanel = useRef<HTMLElement>(null);
    const deleteRequestInFlight = useRef(false);
    const guidePanel = useRef<HTMLElement>(null);
    const guideRequestVersion = useRef(0);

    useEffect(() => () => { guideRequestVersion.current += 1; }, []);

    useEffect(() => {
        if (deleteTarget) {
            deletePanel.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
            deletePanel.current?.focus();
        }
    }, [deleteTarget]);

    useEffect(() => {
        if (guideTarget) {
            guidePanel.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
            guidePanel.current?.focus();
        }
    }, [guideTarget]);

    const closeGuideLookup = useCallback(() => {
        guideRequestVersion.current += 1;
        setGuideTarget(null);
        setKnownCode("");
        setGuideError("");
        setCheckingCode(false);
    }, []);

    const loadRows = useCallback(async () => {
        if (deleteRequestInFlight.current) return;
        setDeleteTarget(null);
        closeGuideLookup();
        setLoading(true);
        setCanMutate(false);
        setError("");
        setIssuedCode(null);
        setGuideText("");
        setDisplayWarning("");
        try {
            const res = await fetch("/api/teacher/parent-codes", { cache: "no-store" });
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.error || "목록을 불러오지 못했습니다.");
            setRows(data.rows || []);
            setCanMutate(data.canMutate !== false);
            setSecureMode(data.secureMode === true);
            setDisplayWarning(data.warning || "");
        } catch (err) {
            setError(err instanceof Error ? err.message : "목록을 불러오지 못했습니다.");
        } finally {
            setLoading(false);
        }
    }, [closeGuideLookup]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void loadRows();
    }, [loadRows]);

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter(row =>
            row.name.toLowerCase().includes(q) ||
            row.code.includes(q) ||
            row.school.toLowerCase().includes(q) ||
            row.grade.toLowerCase().includes(q) ||
            row.className.toLowerCase().includes(q),
        );
    }, [rows, search]);

    const stats = useMemo(() => {
        const active = rows.filter(row => (row.codeIssued ?? Boolean(row.code)) && row.source === "database").length;
        const reference = rows.filter(row => row.source === "reference").length;
        const inactive = rows.filter(row => row.source === "inactive").length;
        const siblings = rows.reduce<Record<string, number>>((acc, row) => {
            if (row.code) acc[row.code] = (acc[row.code] || 0) + 1;
            return acc;
        }, {});
        return {
            students: rows.length,
            active,
            reference,
            inactive,
            siblingGroups: Object.values(siblings).filter(count => count > 1).length,
        };
    }, [rows]);
    const hasReferenceOnlyCodes = stats.reference > 0;

    const requestJson = async (
        method: "POST" | "PATCH" | "DELETE",
        body: Record<string, unknown>,
        successText: string,
        actionKey: string,
    ) => {
        if (!canMutate) {
            setError("현재 로컬 기준표 모드라서 발급/재발급/삭제를 실행할 수 없습니다. SUPABASE_SERVICE_ROLE_KEY가 있는 환경에서 실행해주세요.");
            return null;
        }
        setSaving(actionKey);
        closeGuideLookup();
        setError("");
        setNotice("");
        setIssuedCode(null);
        setGuideText("");
        try {
            const res = await fetch("/api/teacher/parent-codes", {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const data = await res.json();
            if (res.status === 409 && data.code === "REGISTRATION_CHOICE_REQUIRED" && actionKey === "issue") {
                setRegistrationChoice({ body, students: data.archivedStudents || [] });
                return null;
            }
            if (!res.ok || !data.success) throw new Error(data.error || "처리하지 못했습니다.");
            setRows(data.rows || []);
            setCanMutate(data.canMutate !== false);
            setSecureMode(data.secureMode === true);
            setDisplayWarning(data.warning || "");
            if (typeof data.issuedCode === "string" && /^\d{5}$/.test(data.issuedCode)) {
                const names = Array.isArray(data.issuedStudentNames)
                    ? data.issuedStudentNames.filter((name: unknown): name is string => typeof name === "string")
                    : [];
                setIssuedCode({ code: data.issuedCode, names });
                setNotice(`${successText} 아래에서 번호와 안내문을 복사해주세요.`);
            } else {
                setNotice(successText);
            }
            return data;
        } catch (err) {
            setError(err instanceof Error ? err.message : "처리하지 못했습니다.");
            return null;
        } finally {
            setSaving("");
        }
    };

    const issueCode = async () => {
        const name = form.name.trim().replace(/\s+/g, "");
        if (name.length < 2) {
            setError("학생 이름을 입력해주세요.");
            return;
        }
        setRegistrationChoice(null);
        const result = await requestJson(
            "POST",
            { name, pin: form.pin, school: form.school, grade: form.grade, className: form.className },
            `${name} 학부모 인증번호를 발급했습니다.`,
            "issue",
        );
        if (result) setForm(EMPTY_FORM);
    };

    const confirmRegistration = async (registrationMode: "new" | "restore", studentId?: string) => {
        if (!registrationChoice || saving) return;
        const result = await requestJson("POST", { ...registrationChoice.body, registrationMode, studentId },
            registrationMode === "new" ? "이전 기록과 분리하여 새 학생으로 등록했습니다." : "이전 학생 기록을 복원했습니다. 학생은 회원가입에서 로그인 비밀번호를 다시 설정해주세요.", "issue");
        if (result) { setRegistrationChoice(null); setForm(EMPTY_FORM); }
    };

    const reissueCode = (row: ParentCodeRow) => {
        if (!window.confirm(`${row.name} 학부모 인증번호를 재발급할까요?\n기존 번호는 사용할 수 없게 됩니다. 새 번호를 학부모님께 다시 전달해주세요.`)) return;
        return requestJson(
            "PATCH",
            { studentId: row.studentId, name: row.name, school: row.school, grade: row.grade, className: row.className },
            `${row.name} 인증번호를 새로 발급했습니다.`,
            `reissue-${row.name}`,
        );
    };

    const startEdit = (row: ParentCodeRow) => {
        setEditingRow(row);
        setEditForm({ name: row.name, pin: secureMode ? "" : row.code, school: row.school, grade: row.grade, className: row.className });
        setError("");
        setNotice("");
    };

    const saveEdit = async () => {
        if (!editingRow) return;
        const name = editForm.name.trim().replace(/\s+/g, "");
        const pin = editForm.pin.replace(/\D/g, "").slice(0, 5);
        if (name.length < 2 || (!secureMode && pin.length !== 5)) {
            setError(secureMode ? "학생 이름을 확인해주세요." : "학생 이름과 5자리 인증번호를 확인해주세요.");
            return;
        }
        const result = await requestJson(
            "POST",
            { action: secureMode ? "edit" : undefined, studentId: editingRow.studentId, name, pin, school: editForm.school, grade: editForm.grade, className: editForm.className },
            `${name} 학생 정보를 수정했습니다.`,
            `edit-${editingRow.name}`,
        );
        if (result) {
            setEditingRow(null);
            setEditForm(EMPTY_FORM);
        }
    };

    const deleteStudent = (row: ParentCodeRow) => {
        if (saving || deleteRequestInFlight.current) return;
        closeGuideLookup();
        setError("");
        setNotice("");
        setDeleteCompleted(false);
        setDeleteTarget(row);
    };

    const confirmDeleteStudent = async () => {
        if (!deleteTarget || deleteCompleted || deleteRequestInFlight.current) return;
        deleteRequestInFlight.current = true;
        try {
            const result = await requestJson("DELETE", { name: deleteTarget.name, studentId: deleteTarget.studentId },
                `${deleteTarget.name} 학생을 운영 명단에서 삭제했습니다. 기존 학습 기록은 보관됩니다.`, `delete-${deleteTarget.name}`);
            if (result) setDeleteCompleted(true);
        } finally {
            deleteRequestInFlight.current = false;
        }
    };

    const seedBaseline = async () => {
        if (!window.confirm("기준표에 있는 학생 38명의 인증번호를 DB에 활성화할까요?")) return;
        await requestJson("POST", { action: "seedBaseline" }, "기준표 인증번호를 DB에 활성화했습니다.", "seed");
    };

    const saveSiblingGroup = async () => {
        const names = groupNames
            .split(/[,\n]/)
            .map(name => name.trim().replace(/\s+/g, ""))
            .filter(Boolean);
        if (names.length < 2) {
            setError("형제/자매로 묶을 학생 이름을 2명 이상 입력해주세요.");
            return;
        }
        await requestJson(
            "PATCH",
            { action: "group", names, pin: groupPin },
            `${names.join(", ")} 학생을 같은 학부모 인증번호로 묶었습니다.`,
            "group",
        );
    };

    const displayCode = (row: ParentCodeRow) => row.source === "database"
        ? row.code || (issuedCode?.names.includes(row.name) ? issuedCode.code : "")
        : "";

    const copyGuide = async (names: string[], code: string) => {
        if (!/^[0-9]{5}$/.test(code)) return;
        const text = [
            "[코딩쏙 학부모 포털 안내]",
            "",
            `학생 이름: ${names.join(", ")}`,
            `학부모 인증번호: ${code}`,
            "접속 주소: https://www.codingssok.com/parent/feedback",
            "",
            "앱 또는 홈페이지에서 학생 이름과 인증번호를 입력하면 수업 피드백과 학습 현황을 확인할 수 있습니다.",
        ].join("\n");

        setGuideText(text);
        setError("");
        try {
            await navigator.clipboard.writeText(text);
            setNotice(`${names.join(", ")} 안내문을 복사했습니다. 학부모님께 개별 메시지로 전달해주세요.`);
        } catch {
            setError("자동 복사가 되지 않았습니다. 아래 안내문을 길게 누르거나 전체 선택해서 직접 복사해주세요.");
        }
    };

    const copyIssuedCode = async () => {
        if (!issuedCode) return;
        const names = issuedCode.names.join(", ") || "선택한 학생";
        try {
            await navigator.clipboard.writeText(`학생: ${names}\n학부모 인증번호: ${issuedCode.code}`);
            setNotice("새 인증번호를 복사했습니다. 학부모님께 안전하게 전달해주세요.");
        } catch {
            setError("인증번호 복사에 실패했습니다.");
        }
    };

    const openGuide = (row: ParentCodeRow) => {
        closeGuideLookup();
        const code = displayCode(row);
        if (code) { void copyGuide([row.name], code); return; }
        setGuideText("");
        setGuideTarget(row);
    };

    const verifyAndCopyGuide = async () => {
        if (!guideTarget || checkingCode) return;
        const version = ++guideRequestVersion.current;
        const target = guideTarget;
        const code = knownCode;
        setCheckingCode(true);
        setGuideError("");
        try {
            const res = await fetch("/api/teacher/parent-code-guide", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ studentId: target.studentId || target.id, name: target.name, code }),
                cache: "no-store",
            });
            const data = await res.json();
            if (guideRequestVersion.current !== version) return;
            if (!res.ok || !data.success || data.verified !== true) throw new Error(data.error || "번호를 확인하지 못했습니다.");
            closeGuideLookup();
            await copyGuide([target.name], code);
        } catch (err) {
            if (guideRequestVersion.current === version) setGuideError(err instanceof Error ? err.message : "번호 확인에 실패했습니다.");
        } finally {
            if (guideRequestVersion.current === version) setCheckingCode(false);
        }
    };

    return (
        <div className="code-admin">
            <div className="page-head">
                <div>
                    <div className="eyebrow">학부모 인증 관리</div>
                    <h1>학부모 코드 관리</h1>
                    <p>학생별 인증번호를 발급하고, 형제/자매는 같은 번호로 묶어서 학부모 포털 접근을 관리합니다.</p>
                </div>
                <button className="ghost-btn" onClick={loadRows} disabled={loading || !!saving}>
                    <RefreshCw size={16} strokeWidth={2.4} />
                    새로고침
                </button>
                <a className="ghost-link" href="/teacher/admin/students">
                    학생 로그인 계정 관리
                </a>
            </div>

            <section className="stat-grid">
                <StatCard icon={Users} label="학생 목록" value={studentsLoading && rows.length === 0 ? "-" : String(stats.students)} />
                <StatCard icon={ShieldCheck} label="활성 인증번호" value={String(stats.active)} />
                <StatCard icon={Database} label={secureMode ? "미발급/비활성" : "기준표/미발급"} value={String(stats.reference + stats.inactive)} />
                <StatCard icon={Network} label={secureMode ? "보안 저장 방식" : "형제/자매 묶음"} value={secureMode ? "사용" : String(stats.siblingGroups)} />
            </section>

            <section className="panel edit-panel" aria-label="학생 등록 안내">
                <div className="panel-title">학생 등록 순서</div>
                <p className="hint">
                    이 화면에서는 학생 명부와 학부모 인증번호를 등록합니다. 명부 등록만으로 학생 로그인이 완료되지는 않습니다.
                    학생은 로그인 화면의 회원가입에서 학생 이름, 학부모 인증번호 5자리, 사용할 비밀번호 4자리를 입력해야 합니다.
                    학부모 인증번호와 학생 로그인 비밀번호는 서로 다른 번호입니다.
                </p>
                <a className="ghost-link" href="/login">학생 회원가입 화면</a>
            </section>

            {(error || notice) && (
                <div className={error ? "alert error" : "alert ok"}>
                    {error ? <AlertCircle size={17} strokeWidth={2.5} /> : <CheckCircle size={17} strokeWidth={2.5} />}
                    {error || notice}
                </div>
            )}

            {displayWarning && <div className="alert warn" role="status">{displayWarning}</div>}

            {issuedCode && (
                <div className="issued-code" role="status">
                    <div>
                        <strong>이번에 발급한 번호 {issuedCode.code}</strong>
                        <span>{issuedCode.names.join(", ") || "선택한 학생"} · 학부모님께 개별적으로 전달해주세요.</span>
                    </div>
                    <button className="outline-btn" onClick={copyIssuedCode}>번호 복사</button>
                    <button className="outline-btn" onClick={() => copyGuide(issuedCode.names, issuedCode.code)}>안내문 복사</button>
                    <button className="outline-btn" onClick={() => { setIssuedCode(null); setGuideText(""); }}>확인 완료</button>
                </div>
            )}

            {guideText && (
                <section className="panel edit-panel" aria-label="학부모 안내문">
                    <div className="panel-title">학부모님께 문자로 보낼 안내문</div>
                    <textarea aria-label="안내문 내용" value={guideText} readOnly rows={12} onFocus={event => event.currentTarget.select()} />
                    <p className="hint">복사한 내용을 문자에 붙여넣어 해당 학부모님께 보내주세요. 이 버튼이 문자를 자동 발송하지는 않습니다. 인증번호가 있으므로 단체 대화방에는 보내지 마세요.</p>
                    <button className="outline-btn" onClick={() => setGuideText("")}>안내문 닫기</button>
                </section>
            )}

            {hasReferenceOnlyCodes && canMutate && (
                <div className="alert warn">
                    <AlertCircle size={17} strokeWidth={2.5} />
                    기준표 상태의 코드는 아직 앱 인증에 적용된 코드가 아닙니다. 학부모에게 안내하기 전에 기준표 전체 활성화 또는 개별 재발급을 먼저 실행해주세요.
                </div>
            )}

            {editingRow && (
                <section className="panel edit-panel">
                    <div className="panel-title">
                        <Edit3 size={19} strokeWidth={2.6} />
                        {editingRow.name} 학생 정보 수정
                    </div>
                    <div className="form-row edit-row">
                        <input value={editForm.name} readOnly aria-label="학생 이름" />
                        {!secureMode && (
                            <input
                                value={editForm.pin}
                                onChange={event => setEditForm(prev => ({ ...prev, pin: event.target.value.replace(/\D/g, "").slice(0, 5) }))}
                                placeholder="학부모 인증번호"
                                inputMode="numeric"
                                maxLength={5}
                            />
                        )}
                        <input
                            value={editForm.school}
                            onChange={event => setEditForm(prev => ({ ...prev, school: event.target.value.slice(0, 40) }))}
                            placeholder="학교"
                        />
                        <input
                            value={editForm.grade}
                            onChange={event => setEditForm(prev => ({ ...prev, grade: event.target.value.slice(0, 20) }))}
                            placeholder="학년"
                        />
                        <input
                            value={editForm.className}
                            onChange={event => setEditForm(prev => ({ ...prev, className: event.target.value }))}
                            placeholder="반/메모"
                        />
                        <button className="primary-btn" onClick={saveEdit} disabled={!canMutate || saving === `edit-${editingRow.name}`}>
                            수정 저장
                        </button>
                        <button className="outline-btn" onClick={() => setEditingRow(null)}>
                            취소
                        </button>
                    </div>
                    <p className="hint">{secureMode ? "번호 확인과 안내문 복사는 아래 목록에서 할 수 있습니다. 번호 변경은 재발급 버튼을 이용해주세요." : "인증번호를 바꾸면 기존 앱 세션은 다음 조회부터 인증이 풀리고, 새 번호로 다시 인증해야 합니다."}</p>
                </section>
            )}

            {registrationChoice && (
                <section className="panel edit-panel" aria-label="재등록 방식 선택" role="alert">
                    <div className="panel-title">{String(registrationChoice.body.name)} 학생의 이전 기록이 있습니다</div>
                    <p className="hint">새로 시작하면 기존 기록은 보관하고 새 학생으로 등록합니다. 복원하면 선택한 학생의 학습·출결·피드백 기록이 이어집니다.</p>
                    <button className="primary-btn" disabled={!!saving} onClick={() => void confirmRegistration("new")}>새 학습 기록으로 시작</button>
                    {registrationChoice.students.map(student => (
                        <div key={student.id} style={{ marginTop: 12 }}>
                            <span>{[student.name, student.school, student.grade, student.updated_at ? `보관 ${student.updated_at.slice(0, 10)}` : null].filter(Boolean).join(" · ")} </span>
                            <button className="outline-btn" disabled={!!saving} onClick={() => void confirmRegistration("restore", student.id)}>이 학생의 이전 기록 복원</button>
                        </div>
                    ))}
                    <button className="outline-btn" disabled={!!saving} onClick={() => setRegistrationChoice(null)} style={{ marginTop: 12 }}>취소</button>
                </section>
            )}

            <section className="work-grid">
                <div className="panel">
                    <div className="panel-title">
                        <Plus size={19} strokeWidth={2.6} />
                        새 학생 코드 발급
                    </div>
                    <div className="form-row">
                        <input
                            value={form.name}
                            onChange={event => setForm(prev => ({ ...prev, name: event.target.value }))}
                            placeholder="학생 이름"
                        />
                        <input
                            value={form.pin}
                            onChange={event => setForm(prev => ({ ...prev, pin: event.target.value.replace(/\D/g, "").slice(0, 5) }))}
                            placeholder="5자리 번호 비우면 자동"
                            inputMode="numeric"
                            maxLength={5}
                        />
                        <input
                            value={form.school}
                            onChange={event => setForm(prev => ({ ...prev, school: event.target.value.slice(0, 40) }))}
                            placeholder="학교"
                        />
                        <input
                            value={form.grade}
                            onChange={event => setForm(prev => ({ ...prev, grade: event.target.value.slice(0, 20) }))}
                            placeholder="학년"
                        />
                        <input
                            value={form.className}
                            onChange={event => setForm(prev => ({ ...prev, className: event.target.value }))}
                            placeholder="반/메모"
                        />
                        <button className="primary-btn" onClick={issueCode} disabled={!canMutate || saving === "issue"}>
                            <Plus size={16} strokeWidth={2.6} />
                            {saving === "issue" ? "발급 중" : "코드 발급"}
                        </button>
                    </div>
                    <p className="hint">
                        {canMutate
                            ? "이미 있는 학생 이름을 입력하면 같은 학생에게 새 인증번호로 재발급됩니다."
                            : "현재는 로컬 기준표 모드입니다. 실제 코드 발급은 서비스 키가 있는 환경에서 가능합니다."}
                    </p>
                </div>

                <div className="panel">
                    <div className="panel-title">
                        <Network size={19} strokeWidth={2.6} />
                        형제/자매 묶기
                    </div>
                    <div className="group-form">
                        <textarea
                            value={groupNames}
                            onChange={event => setGroupNames(event.target.value)}
                            placeholder="학생 이름을 줄바꿈 또는 쉼표로 입력"
                        />
                        <div className="group-side">
                            <input
                                value={groupPin}
                                onChange={event => setGroupPin(event.target.value.replace(/\D/g, "").slice(0, 5))}
                                placeholder="공통 번호"
                                inputMode="numeric"
                                maxLength={5}
                            />
                            <button className="dark-btn" onClick={saveSiblingGroup} disabled={!canMutate || saving === "group"}>
                                같은 번호로 묶기
                            </button>
                        </div>
                    </div>
                </div>
            </section>

            <section className="table-panel">
                <div className="table-toolbar">
                    <div>
                        <h2>학부모 인증번호 목록</h2>
                        <p>피드백 row 수 합계 {rows.reduce((sum, row) => sum + (row.feedbackRows || 0), 0)}</p>
                        {secureMode && <p>발급 직후 번호와 안내문을 복사해주세요. 번호가 표시되지 않고 기존 번호도 모르시면 재발급이 필요합니다. 재발급하면 기존 번호가 바뀝니다.</p>}
                    </div>
                    <div className="toolbar-actions">
                        {secureMode === false && !loading && (
                            <button className="outline-btn" onClick={seedBaseline} disabled={!canMutate || saving === "seed"}>
                                <Database size={16} strokeWidth={2.4} />
                                기준표 전체 활성화
                            </button>
                        )}
                        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="학생 검색" />
                    </div>
                </div>

                {deleteTarget && (
                    <section ref={deletePanel} tabIndex={-1} className="panel edit-panel" aria-label="학생 삭제 확인"
                        onKeyDown={event => { if (event.key === "Escape" && !deleteRequestInFlight.current) setDeleteTarget(null); }}>
                        <div className="panel-title">{deleteTarget.name} 학생 삭제 확인</div>
                        {deleteCompleted ? (
                            <p className="alert ok" role="status">운영 명단에서 삭제했습니다. 기존 학습 기록은 보관됩니다.</p>
                        ) : (
                            <>
                                <p>이 학생을 운영 명단에서 삭제할까요?</p>
                                <p className="hint">학생 로그인과 학부모 인증번호가 비활성화됩니다. 기존 학습 기록은 보관되며, 운영 명단에서는 제외됩니다.</p>
                                {error && <p className="alert error" role="alert">{error}</p>}
                            </>
                        )}
                        <div className="row-actions">
                            {!deleteCompleted && <button className="danger-btn" onClick={confirmDeleteStudent} disabled={!canMutate || !!saving}>
                                {saving === `delete-${deleteTarget.name}` ? "삭제 처리 중…" : "삭제 확인"}
                            </button>}
                            <button className="outline-btn" onClick={() => setDeleteTarget(null)} disabled={!!saving}>{deleteCompleted ? "확인" : "취소"}</button>
                        </div>
                    </section>
                )}

                {guideTarget && (
                    <section ref={guidePanel} tabIndex={-1} className="panel edit-panel" aria-label="안내문 인증번호 확인">
                        <div className="panel-title">{guideTarget.name} 학부모 안내문</div>
                        <p>기존 번호가 저장 화면에 표시되지 않아 바로 복사할 수 없습니다. 알고 계신 번호를 입력하면 변경 없이 확인하고 복사합니다.</p>
                        <label>기존 학부모 인증번호
                            <input aria-label="기존 학부모 인증번호" inputMode="numeric" autoComplete="off" maxLength={5} value={knownCode} disabled={checkingCode}
                                onChange={event => setKnownCode(event.target.value.replace(/\D/g, "").slice(0, 5))} placeholder="알고 계신 5자리 번호" />
                        </label>
                        <div className="row-actions">
                            <button className="outline-btn" onClick={verifyAndCopyGuide} disabled={checkingCode || knownCode.length !== 5}>{checkingCode ? "확인 중" : "기존 번호 확인 후 복사"}</button>
                            <button className="outline-btn" onClick={() => reissueCode(guideTarget)} disabled={!canMutate || checkingCode || !!saving}>번호를 모르면 재발급</button>
                            <button className="outline-btn" onClick={closeGuideLookup}>닫기</button>
                        </div>
                        <p className="hint">재발급을 선택하면 기존 번호가 바뀝니다. 먼저 기존에 보내신 문자에서 번호를 확인해보세요.</p>
                        {guideError && <p className="alert error" role="alert">{guideError}</p>}
                    </section>
                )}

                <div className="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>번호</th>
                                <th>학생 이름</th>
                                <th>학교</th>
                                <th>학년</th>
                                <th>학부모 인증번호</th>
                                <th>피드백 row 수</th>
                                <th>상태</th>
                                <th>발급일</th>
                                <th>안내문</th>
                                <th>관리</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan={10} className="empty">목록을 불러오는 중입니다.</td>
                                </tr>
                            ) : filteredRows.length === 0 ? (
                                <tr>
                                    <td colSpan={10} className="empty">표시할 학생이 없습니다.</td>
                                </tr>
                            ) : (
                                filteredRows.map((row, index) => (
                                    <tr key={row.id}>
                                        <td>{index + 1}</td>
                                        <td>
                                            <div className="student-cell">
                                                <strong>{row.name}</strong>
                                                <span>{row.className || (row.linked ? "계정 연동" : "계정 미연동")}</span>
                                            </div>
                                        </td>
                                        <td>{row.school || "-"}</td>
                                        <td>{row.grade || "-"}</td>
                                        <td>
                                            <span className="pin">{displayCode(row) || (row.codeIssued ? "번호 확인 불가" : "미발급")}</span>
                                        </td>
                                        <td>{row.feedbackRows}</td>
                                        <td>
                                            <span className={`badge ${row.source === "database" ? "active" : row.source === "reference" ? "ref" : "inactive"}`}>
                                                {row.source === "database" ? "활성" : row.source === "reference" ? "기준표 · 활성화 필요" : row.studentStatus === "deactivated" ? "비활성" : "미발급"}
                                            </span>
                                        </td>
                                        <td>{formatDate(row.issuedAt)}</td>
                                        <td>
                                            <button className="mini-btn" aria-label={`${row.name} 안내문 복사`} onClick={() => openGuide(row)} disabled={row.source !== "database" || !!saving}>
                                                안내문 복사
                                            </button>
                                        </td>
                                        <td>
                                            <div className="row-actions">
                                                <button className="mini-btn" onClick={() => reissueCode(row)} disabled={!canMutate || saving === `reissue-${row.name}`}>
                                                    재발급
                                                </button>
                                                <button className="mini-btn" onClick={() => startEdit(row)} disabled={!canMutate || saving === `edit-${row.name}`}>
                                                    편집
                                                </button>
                                                <button className="danger-btn" onClick={() => deleteStudent(row)} disabled={!canMutate || !!saving}>
                                                    학생 삭제
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </section>

            <style>{styles}</style>
        </div>
    );
}

function StatCard({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
    return (
        <div className="stat-card">
            <span className="stat-icon">
                <Icon size={21} strokeWidth={2.4} />
            </span>
            <div>
                <div className="stat-value">{value}</div>
                <div className="stat-label">{label}</div>
            </div>
        </div>
    );
}

function formatDate(value: string | null) {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toLocaleDateString("ko-KR", { year: "2-digit", month: "2-digit", day: "2-digit" });
}

const styles = `
.code-admin {
    min-height: 100vh;
    color: #111827;
    background: #f4f6f9;
    font-family: 'Pretendard', 'Noto Sans KR', sans-serif;
}
.page-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 20px;
    margin-bottom: 22px;
}
.eyebrow {
    font-size: 12px;
    font-weight: 900;
    letter-spacing: 0;
    color: #4b5563;
    margin-bottom: 8px;
}
h1 {
    margin: 0;
    font-size: 30px;
    line-height: 1.2;
    font-weight: 900;
    letter-spacing: 0;
}
.page-head p {
    margin: 10px 0 0;
    color: #64748b;
    font-size: 14px;
    line-height: 1.7;
}
.stat-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 16px;
}
.stat-card {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 86px;
    padding: 16px;
    border: 1px solid #dce6f2;
    background: #ffffff;
    border-radius: 8px;
}
.stat-icon {
    width: 42px;
    height: 42px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    color: #2563eb;
    background: #eff6ff;
}
.stat-value {
    font-size: 25px;
    line-height: 1;
    font-weight: 950;
}
.stat-label {
    margin-top: 6px;
    font-size: 12px;
    font-weight: 800;
    color: #64748b;
}
.alert {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 10px 14px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 800;
    margin-bottom: 16px;
}
.alert.error {
    border: 1px solid #fecaca;
    background: #fff1f2;
    color: #dc2626;
}
.alert.ok {
    border: 1px solid #bbf7d0;
    background: #f0fdf4;
    color: #15803d;
}
.alert.warn {
    border: 1px solid #fed7aa;
    background: #fff7ed;
    color: #c2410c;
}
.issued-code {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 16px;
    margin-bottom: 16px;
    border: 1px solid #93c5fd;
    border-radius: 8px;
    background: #eff6ff;
}
.issued-code > div {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 4px;
}
.issued-code strong {
    color: #1e3a8a;
    font-size: 18px;
}
.issued-code span {
    color: #475569;
    font-size: 12px;
    font-weight: 700;
}
.work-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(320px, 0.65fr);
    gap: 14px;
    margin-bottom: 16px;
}
.panel, .table-panel {
    border: 1px solid #dce6f2;
    background: #ffffff;
    border-radius: 8px;
    padding: 16px;
}
.panel-title {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #0f172a;
    font-size: 15px;
    font-weight: 950;
    margin-bottom: 14px;
}
.panel-title svg {
    color: #2563eb;
    flex-shrink: 0;
}
.form-row {
    display: grid;
    grid-template-columns: minmax(140px, 1.15fr) minmax(120px, 0.85fr) minmax(140px, 1fr) minmax(90px, 0.7fr) minmax(130px, 1fr) auto;
    gap: 8px;
}
input, textarea {
    width: 100%;
    border: 1px solid #d6e0ec;
    background: #fbfdff;
    color: #0f172a;
    border-radius: 8px;
    min-height: 42px;
    padding: 0 12px;
    outline: none;
    font-family: inherit;
    font-size: 13px;
    font-weight: 700;
    box-sizing: border-box;
}
textarea {
    min-height: 92px;
    padding: 11px 12px;
    resize: vertical;
    line-height: 1.55;
}
input:focus, textarea:focus {
    border-color: #2563eb;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
}
.hint {
    margin: 10px 0 0;
    color: #94a3b8;
    font-size: 12px;
    line-height: 1.6;
}
button {
    font-family: inherit;
}
.primary-btn, .dark-btn, .ghost-btn, .outline-btn, .mini-btn, .danger-btn {
    border: none;
    border-radius: 8px;
    font-weight: 900;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
}
.primary-btn {
    min-height: 42px;
    padding: 0 16px;
    color: #ffffff;
    background: #1f2937;
}
.dark-btn {
    min-height: 42px;
    padding: 0 14px;
    color: #ffffff;
    background: #111827;
    font-size: 12px;
}
.ghost-btn, .outline-btn {
    min-height: 40px;
    padding: 0 13px;
    color: #1e3a8a;
    background: #ffffff;
    border: 1px solid #cfe0f5;
}
.ghost-link {
    min-height: 40px;
    padding: 0 13px;
    color: #1e3a8a;
    background: #ffffff;
    border: 1px solid #cfe0f5;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 900;
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.mini-btn {
    min-height: 32px;
    padding: 0 10px;
    color: #1d4ed8;
    background: #eff6ff;
}
.danger-btn {
    min-height: 32px;
    padding: 0 10px;
    color: #dc2626;
    background: #fff1f2;
}
button:disabled {
    opacity: 0.55;
    cursor: default;
}
.group-form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 158px;
    gap: 8px;
}
.group-side {
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.edit-panel {
    margin-bottom: 16px;
}
.edit-row {
    grid-template-columns: minmax(140px, 1fr) minmax(120px, 0.8fr) minmax(140px, 1fr) minmax(90px, 0.7fr) minmax(130px, 1fr) auto auto;
}
.table-toolbar {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 14px;
}
.table-toolbar h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 950;
}
.table-toolbar p {
    margin: 6px 0 0;
    font-size: 12px;
    color: #64748b;
    font-weight: 700;
}
.toolbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}
.toolbar-actions input {
    width: 210px;
}
.table-wrap {
    overflow: auto;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
}
table {
    width: 100%;
    min-width: 1120px;
    border-collapse: collapse;
    background: #ffffff;
}
th {
    background: #f8fafc;
    color: #475569;
    font-size: 12px;
    font-weight: 950;
    text-align: left;
    padding: 11px 12px;
    border-bottom: 1px solid #e2e8f0;
}
td {
    padding: 11px 12px;
    border-bottom: 1px solid #eef2f7;
    font-size: 13px;
    font-weight: 700;
    color: #1f2937;
}
tr:last-child td {
    border-bottom: none;
}
.student-cell {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.student-cell strong {
    font-size: 14px;
    color: #0f172a;
}
.student-cell span {
    font-size: 11px;
    color: #94a3b8;
}
.pin {
    font-family: 'JetBrains Mono', Consolas, monospace;
    letter-spacing: 0.08em;
    font-size: 15px;
    font-weight: 950;
    color: #0f172a;
}
.badge {
    display: inline-flex;
    min-height: 24px;
    align-items: center;
    padding: 0 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 950;
}
.badge.active {
    background: #dcfce7;
    color: #15803d;
}
.badge.ref {
    background: #f1f5f9;
    color: #64748b;
}
.badge.inactive {
    background: #fff7ed;
    color: #c2410c;
}
.row-actions {
    display: flex;
    gap: 6px;
}
.empty {
    height: 110px;
    text-align: center;
    color: #94a3b8;
}
@media (max-width: 1100px) {
    .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .work-grid { grid-template-columns: 1fr; }
}
@media (max-width: 767px) {
    .code-admin { padding-top: 2px; }
    .page-head { flex-direction: column; }
    h1 { font-size: 28px; }
    .stat-grid { grid-template-columns: 1fr; }
    .form-row { grid-template-columns: 1fr; }
    .group-form { grid-template-columns: 1fr; }
    .table-toolbar { align-items: stretch; flex-direction: column; }
    .toolbar-actions { flex-direction: column; align-items: stretch; }
    .toolbar-actions input { width: 100%; }
    .issued-code { align-items: stretch; flex-direction: column; }
}
`;
