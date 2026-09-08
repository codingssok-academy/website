// Read-only prerequisite check, NOT the full login -> feedback integration test.
import { pathToFileURL } from 'node:url';
import { checkLiveNotion } from './check-fresh-notion-live.mjs';

export async function runConnectionSession(credentials, fetcher = fetch, notionCheck = checkLiveNotion) {
    let stage = 'credentials';
    try {
        if (!/^sb_secret_[A-Za-z0-9_-]{20,500}$/.test(credentials?.databaseKey || '')
            || !/^(ntn_|secret_)[A-Za-z0-9_-]{20,500}$/.test(credentials?.notionKey || '')) throw new Error();
        const counts = {};
        for (const table of ['students', 'profiles', 'parent_student_links', 'student_growth_records', 'student_attendance_records']) {
            stage = `database-${table}`;
            const response = await fetcher(`https://opcdcuedhwyuyhzaubpu.supabase.co/rest/v1/${table}?select=id&limit=0`, {
                method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
                headers: { apikey: credentials.databaseKey, Prefer: 'count=exact', 'User-Agent': 'codingssok-server-diagnostic/1.0' },
            });
            if (!response.ok) throw new Error();
            const match = /\/(\d+)$/.exec(response.headers.get('content-range') || '');
            if (!match) throw new Error();
            counts[table] = Number(match[1]);
        }
        if (Object.values(counts).some(count => count !== 0)) return { ok: false, stage: 'test-data-not-empty', websiteSessionVerified: false };
        stage = 'notion';
        const notion = await notionCheck(credentials.notionKey, fetcher);
        if (!notion.ok) throw new Error();
        return { ok: true, databaseCounts: counts, notionPrivateCheckPassed: true, websiteSessionVerified: false, readOnly: true };
    } catch {
        // Never serialize exceptions, credentials or upstream response bodies.
        return { ok: false, stage, websiteSessionVerified: false };
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    let input = '';
    let credentials;
    try {
        if (process.argv.length !== 3 || process.argv[2] !== '--read-only') throw new Error();
        for await (const chunk of process.stdin) {
            input += chunk;
            if (input.length > 2048) throw new Error();
        }
        credentials = JSON.parse(input);
        const result = await runConnectionSession(credentials);
        console.log(JSON.stringify(result));
        if (!result.ok) process.exitCode = 1;
    } catch {
        console.log(JSON.stringify({ ok: false, stage: 'input', websiteSessionVerified: false }));
        process.exitCode = 1;
    } finally {
        input = '';
        if (credentials) { credentials.databaseKey = ''; credentials.notionKey = ''; }
    }
}
