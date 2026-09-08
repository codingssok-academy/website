export const MATERIAL_BUCKET = "growth-course-materials";
export const MATERIAL_MAX_BYTES = 10 * 1024 * 1024;
export const MATERIAL_TYPES: Record<string, string> = {
    pdf: "application/pdf", ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export function validMaterialId(value: unknown): value is string {
    return typeof value === "string" && /^[\p{L}\p{N}_.:-]{1,100}$/u.test(value);
}
export function materialFileType(name: string, size: number) {
    const extension = name.split(".").pop()?.toLowerCase() ?? "";
    if (!MATERIAL_TYPES[extension] || size < 1 || size > MATERIAL_MAX_BYTES || name.length > 160 || /[\\/\x00-\x1f]/.test(name)) return null;
    return { extension, mime: MATERIAL_TYPES[extension] };
}
