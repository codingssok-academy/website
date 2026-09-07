// Explicit, read-only test. No Supabase access, environment reads, or key persistence.
import { pathToFileURL } from 'node:url';
import { checkFreshNotionSchema, FEEDBACK_NOTION_VERSION } from './lib/fresh-notion-schema-check.mjs';

export const TEST_DATABASE = '34d4099d-c729-484f-b3dd-3fd8a345d811';
export const TEST_PAGE = '3d49bd0e-91c9-8161-99f7-ccf8656477a2';
const STUDENT = '11111111-1111-4111-8111-111111111111';
const normalized = value => typeof value === 'string' ? value.replaceAll('-', '').toLowerCase() : '';

export async function checkLiveNotion(key, fetcher = fetch) {
    let stage = 'credential';
    try {
        if (typeof key !== 'string' || !/^(ntn_|secret_)[A-Za-z0-9_-]{20,500}$/.test(key)) throw new Error();
        async function request(path, body) {
            const response = await fetcher(`https://api.notion.com/v1/${path}`, {
                method: body ? 'POST' : 'GET', redirect: 'error', cache: 'no-store',
                headers: { Authorization: `Bearer ${key}`, 'Notion-Version': FEEDBACK_NOTION_VERSION, 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(10000), ...(body ? { body: JSON.stringify(body) } : {}),
            });
            if (!response.ok) throw new Error();
            return response.json();
        }
        stage = 'schema';
        const database = await request(`databases/${TEST_DATABASE}`);
        const schema = checkFreshNotionSchema({ notionVersion: FEEDBACK_NOTION_VERSION, database }, TEST_DATABASE);
        if (!schema.schemaCompatible) return { ok: false, stage, issueCodes: schema.issues.map(issue => issue.code) };
        stage = 'fake-page';
        const page = await request(`pages/${TEST_PAGE}`);
        const props = page.properties || {};
        const student = props['학생 ID'];
        if (page.object !== 'page' || normalized(page.id) !== normalized(TEST_PAGE)
            || page.parent?.type !== 'database_id' || normalized(page.parent.database_id) !== normalized(TEST_DATABASE)
            || page.archived !== false || page.in_trash === true
            || student?.type !== 'rich_text' || !Array.isArray(student.rich_text)
            || student.rich_text.map(t => t.plain_text).join('') !== STUDENT
            || props['피드백 상태']?.type !== 'status' || props['피드백 상태'].status?.name !== '완료'
            || props['학부모 공개']?.type !== 'checkbox' || props['학부모 공개'].checkbox !== false) throw new Error();
        stage = 'unpublished-filter';
        const list = await request(`databases/${TEST_DATABASE}/query`, {
            page_size: 1, filter: { and: [
                { property: '학생 ID', rich_text: { equals: STUDENT } },
                { property: '피드백 상태', status: { equals: '완료' } },
                { property: '학부모 공개', checkbox: { equals: true } },
            ] },
        });
        if (list.object !== 'list' || !Array.isArray(list.results) || list.results.length !== 0 || list.has_more !== false) throw new Error();
        return { ok: true, schemaCompatible: true, fakePageReadable: true, unpublishedQueryEmpty: true,
            websiteSessionVerified: false, internalMemoFilteringVerified: false };
    } catch {
        // Never echo the key, response, error body, student fields, or third-party message.
        return { ok: false, stage };
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv.length !== 3 || process.argv[2] !== '--live-test') {
        console.error('명시적 --live-test 옵션과 표준입력 비밀 키가 필요합니다.');
        process.exitCode = 2;
    } else {
        let key = '';
        try {
            for await (const chunk of process.stdin) {
                key += chunk.toString();
                if (key.length > 1024) throw new Error();
            }
            const report = await checkLiveNotion(key.trim());
            key = '';
            console.log(JSON.stringify(report));
            process.exitCode = report.ok ? 0 : 1;
        } catch {
            key = '';
            console.error('비밀 키 입력을 확인하지 못했습니다. 원본은 출력하지 않습니다.');
            process.exitCode = 2;
        }
    }
}
