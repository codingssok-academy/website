import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { usesHashedStudentAccessCodes } from "@/lib/student-access-codes";
import { MATERIAL_BUCKET, materialFileType, validMaterialId } from "@/features/growth-v2/student/course-material";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(req: NextRequest) {
    if (!usesHashedStudentAccessCodes()) return json({ mode: "legacy" });
    const db = await createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return json({ error: "로그인이 필요합니다." }, 401);
    const course = req.nextUrl.searchParams.get("course"), unit = req.nextUrl.searchParams.get("unit");
    if (!validMaterialId(course) || !validMaterialId(unit)) return json({ error: "수업 정보가 올바르지 않습니다." }, 400);
    const { data, error } = await db.from("unit_materials").select("teacher_message,storage_path,original_name,mime_type")
        .eq("course_id", course).eq("unit_id", unit).maybeSingle();
    if (error) return json({ error: "자료를 불러오지 못했습니다." }, 503);
    if (req.nextUrl.searchParams.get("file") === "1") {
        if (!data?.storage_path) return json({ error: "자료가 없거나 열람 권한이 없습니다." }, 404);
        const { data: file, error: fileError } = await db.storage.from(MATERIAL_BUCKET).download(data.storage_path);
        if (fileError || !file) return json({ error: "자료가 없거나 열람 권한이 없습니다." }, 404);
        return new Response(await file.arrayBuffer(), { headers: {
            "Content-Type": data.mime_type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'", "Referrer-Policy": "no-referrer",
            "Content-Disposition": `${data.mime_type === "application/pdf" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(data.original_name)}`,
        } });
    }
    return json({ mode: "private", material: data ? { message: data.teacher_message, name: data.original_name, mime: data.mime_type, hasFile: Boolean(data.storage_path) } : null });
}
export async function POST(req: NextRequest) {
    if (!usesHashedStudentAccessCodes()) return json({ error: "시험 모드 전용입니다." }, 404);
    const db = await createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return json({ error: "로그인이 필요합니다." }, 401);
    const { data: staff, error: roleError } = await db.rpc("codingssok_is_teacher_or_admin");
    if (roleError || staff !== true) return json({ error: "선생님만 자료를 저장할 수 있습니다." }, 403);
    let form: FormData;
    try { form = await req.formData(); } catch { return json({ error: "업로드 형식이 올바르지 않습니다." }, 400); }
    const course = form.get("course"), unit = form.get("unit"), message = form.get("message");
    if (!validMaterialId(course) || !validMaterialId(unit) || typeof message !== "string" || message.length > 5000) return json({ error: "수업 정보 또는 안내문을 확인해 주세요." }, 400);
    const input = form.get("file");
    let uploadedPath: string | null = null;
    let attachment: { storage_path: string; original_name: string; mime_type: string } | undefined;
    if (input instanceof File && input.name) {
        const type = materialFileType(input.name, input.size);
        if (!type) return json({ error: "10MB 이하 PDF·PPT·PPTX만 올릴 수 있습니다." }, 400);
        uploadedPath = `${user.id}/${crypto.randomUUID()}.${type.extension}`;
        let error: unknown;
        try { ({ error } = await db.storage.from(MATERIAL_BUCKET).upload(uploadedPath, input, { contentType: type.mime, upsert: false })); }
        catch { return json({ error: "파일 업로드에 실패했습니다." }, 503); }
        if (error) return json({ error: "파일 업로드에 실패했습니다." }, 503);
        attachment = { storage_path: uploadedPath, original_name: input.name, mime_type: type.mime };
    }
    let error: unknown;
    try { ({ error } = await db.from("unit_materials").upsert({ course_id: course, unit_id: unit, teacher_message: message,
        uploaded_by: user.id, updated_at: new Date().toISOString(), ...attachment }, { onConflict: "course_id,unit_id" })); }
    catch { error = true; }
    if (error) {
        if (uploadedPath) {
            try { await db.storage.from(MATERIAL_BUCKET).remove([uploadedPath]); }
            catch { /* A failed cleanup must not turn a failed save into success. */ }
        }
        return json({ error: "수업 자료 저장에 실패했습니다. 다시 시도해 주세요." }, 503);
    }
    return json({ saved: true });
}
