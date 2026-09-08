"use client";
import { useEffect, useState, type ReactNode } from "react";
type Material = { message: string; name: string | null; mime: string | null; hasFile: boolean };
export function PrivateCourseMaterial({ courseId, unitId, editor = false, legacy }: { courseId: string; unitId: string; editor?: boolean; legacy: ReactNode }) {
    const url = `/api/growth-v2/course-materials?course=${encodeURIComponent(courseId)}&unit=${encodeURIComponent(unitId)}`;
    return <MaterialPanel key={url} url={url} courseId={courseId} unitId={unitId} editor={editor} legacy={legacy} />;
}
function MaterialPanel({ url, courseId, unitId, editor, legacy }: { url: string; courseId: string; unitId: string; editor: boolean; legacy: ReactNode }) {
    const [mode, setMode] = useState("loading");
    const [material, setMaterial] = useState<Material | null>(null);
    const [message, setMessage] = useState("");
    const [file, setFile] = useState<File | null>(null);
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const response = await fetch(url, { cache: "no-store" });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || "자료를 불러오지 못했습니다.");
                if (cancelled) return;
                setMode(data.mode); setMaterial(data.material); setMessage(data.material?.message || "");
            } catch (e) { if (!cancelled) { setMode("error"); setNotice(e instanceof Error ? e.message : "자료 연결을 확인해 주세요."); } }
        })();
        return () => { cancelled = true; };
    }, [url]);
    if (mode === "legacy") return legacy;
    if (mode === "loading") return <p role="status">수업 자료를 확인하고 있어요.</p>;
    if (mode === "error") return <p role="alert">{notice}</p>;
    const save = async () => {
        setBusy(true); setNotice("");
        try {
            const form = new FormData(); form.set("course", courseId); form.set("unit", unitId); form.set("message", message);
            if (file) form.set("file", file);
            const response = await fetch("/api/growth-v2/course-materials", { method: "POST", body: form });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "저장하지 못했습니다.");
            setNotice("저장했습니다. 학생은 로그인 후 자료를 볼 수 있습니다.");
            const refreshed = await fetch(url, { cache: "no-store" });
            if (refreshed.ok) setMaterial((await refreshed.json()).material);
        } catch (e) { setNotice(e instanceof Error ? e.message : "저장하지 못했습니다."); }
        finally { setBusy(false); }
    };
    return <section aria-label="비공개 수업 자료" style={{ padding: 24, border: "1px solid #dbe3ef", borderRadius: 12, background: "white", color: "#1e293b", fontSize: 16, lineHeight: 1.6 }}>
        <h3 style={{ fontSize: 20, margin: "0 0 12px" }}>수업 자료</h3>
        {editor ? <>
            <label>선생님 안내<textarea value={message} maxLength={5000} onChange={e => setMessage(e.target.value)} style={{ display: "block", width: "100%", minHeight: 100, padding: 12, font: "inherit" }} /></label>
            <label style={{ display: "block", margin: "16px 0" }}>PDF·PPT·PPTX 파일 (10MB 이하)<input type="file" accept=".pdf,.ppt,.pptx" disabled={busy} onChange={e => setFile(e.target.files?.[0] || null)} style={{ display: "block", font: "inherit" }} /></label>
            <p>학생 모두가 보는 수업 자료입니다. 학생 개인정보나 개인 피드백은 올리지 마세요.</p>
            <button disabled={busy} onClick={() => void save()} style={{ padding: "10px 20px", font: "inherit" }}>{busy ? "저장 중…" : "수업 자료 저장"}</button>
        </> : <p style={{ whiteSpace: "pre-wrap" }}>{material?.message || "등록된 안내가 없습니다."}</p>}
        {material?.hasFile && <div style={{ marginTop: 16 }}>
            <a href={`${url}&file=1`} target="_blank" rel="noopener noreferrer">{material.name} — {material.mime === "application/pdf" ? "PDF 열기" : "내려받기"}</a>
            {!editor && material.mime === "application/pdf" && <iframe title="수업 PDF 자료" src={`${url}&file=1`} style={{ width: "100%", height: 540, border: 0, marginTop: 12 }} />}
            {material.mime !== "application/pdf" && <p>PPT는 내려받은 뒤 컴퓨터의 프레젠테이션 프로그램으로 열어 주세요.</p>}
        </div>}
        {!editor && !material?.hasFile && <p>등록된 파일이 없습니다.</p>}
        {notice && <p role="status">{notice}</p>}
    </section>;
}
