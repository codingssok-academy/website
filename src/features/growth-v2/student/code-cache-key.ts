// Never import the old unscoped cache: its owner is unknown on shared academy PCs.
export function codeCacheKey(userId: string | undefined, context: string, language: string) {
    return `codingssok-code:v2:${JSON.stringify([userId || "guest", context, language])}`;
}
