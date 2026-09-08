/** Supabase returns database errors as values, not thrown exceptions. */
export async function submissionWasSaved(write: () => PromiseLike<{ error: unknown }>): Promise<boolean> {
    try { return !(await write()).error; }
    catch { return false; }
}
