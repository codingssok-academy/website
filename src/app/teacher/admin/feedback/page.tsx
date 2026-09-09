import { redirect } from "next/navigation";
import { usesHashedStudentAccessCodes } from "@/lib/student-access-codes";
import LegacyFeedbackPage from "./LegacyFeedbackPage";

// Keep the old entry URL, but use the existing Growth writer for the fresh DB.
// Do not mount the legacy client: it reads/writes tables absent from fresh DBs.
export default function FeedbackPage() {
    if (usesHashedStudentAccessCodes()) redirect("/teacher/admin/growth");
    return <LegacyFeedbackPage />;
}
