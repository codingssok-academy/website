import type { ParentSessionPayload } from "@/lib/parent-session";

// Bind a signed session to the exact DB revision, preserving microsecond precision.
// No schema change is needed; changes to student details also require reauthentication.
export function isCurrentParentStudentSession(
    session: ParentSessionPayload,
    student: { id: string; updated_at?: string | null; status?: string | null },
) {
    const version = session.studentVersions?.[student.id];
    return student.status === "active" && typeof version === "string" && version.length > 0
        && version === student.updated_at;
}
