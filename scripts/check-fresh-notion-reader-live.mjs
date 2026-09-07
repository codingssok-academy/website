// One-off test runner. Loads the actual reader and header function without importing
// application environment/Supabase modules. Tokens are stdin-only and never saved.
import fs from 'node:fs';
import ts from 'typescript';
import { TEST_DATABASE, TEST_PAGE } from './check-fresh-notion-live.mjs';

const mode = process.argv[2];
let stage = 'input';
let key = '';
const nativeFetch = globalThis.fetch;
try {
    if (process.argv.length !== 3 || !['--published', '--private'].includes(mode)) throw new Error();
    for await (const chunk of process.stdin) {
        key += chunk.toString();
        if (key.length > 1024) throw new Error();
    }
    key = key.trim();
    if (!/^(ntn_|secret_)[A-Za-z0-9_-]{20,500}$/.test(key)) throw new Error();
    stage = 'load-production-reader';
    const headerSource = fs.readFileSync(new URL('../src/lib/notion-feedback.ts', import.meta.url), 'utf8');
    const ast = ts.createSourceFile('headers.ts', headerSource, ts.ScriptTarget.Latest, true);
    const header = ast.statements.filter(s => ts.isFunctionDeclaration(s) && s.name?.text === 'getNotionFeedbackHeaders');
    const version = ast.statements.filter(s => ts.isVariableStatement(s)
        && s.declarationList.declarations.some(d => ts.isIdentifier(d.name) && d.name.text === 'NOTION_VERSION'));
    if (header.length !== 1 || version.length !== 1) throw new Error();
    const compile = source => ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText;
    const headerExports = {};
    // Always supply an explicit connection. No default resolver is used in this lab.
    new Function('exports', compile(version[0].getText(ast) + '\n' + header[0].getText(ast)))(headerExports);
    const readerExports = {};
    const source = fs.readFileSync(new URL('../src/features/growth-v2/parent/fresh-notion-feedback.ts', import.meta.url), 'utf8');
    new Function('exports', 'require', compile(source))(readerExports, name => {
        if (name !== '@/lib/notion-feedback') throw new Error();
        return headerExports;
    });
    const allowed = new Map([
        [`/v1/databases/${TEST_DATABASE}/query`, 'POST'],
        [`/v1/pages/${TEST_PAGE}`, 'GET'],
        [`/v1/blocks/${TEST_PAGE}/children`, 'GET'],
    ]);
    let calls = 0;
    globalThis.fetch = async (url, options) => {
        const parsed = new URL(url);
        if (parsed.origin !== 'https://api.notion.com' || parsed.username || parsed.password
            || allowed.get(parsed.pathname) !== options?.method || options.redirect !== 'error'
            || ++calls > 15) throw new Error();
        // Avoid bursting Notion's API. The real reader's abort signal still applies.
        await new Promise(resolve => setTimeout(resolve, 400));
        return nativeFetch(url, options);
    };
    const student = { id: '11111111-1111-4111-8111-111111111111', name: '가짜학생 A' };
    const connection = { apiKey: key, databaseId: TEST_DATABASE };
    stage = 'own-record';
    const own = await readerExports.readFreshNotionFeedback(student, connection, { pageId: TEST_PAGE });
    if (mode === '--published') {
        if (own.length !== 1) throw new Error();
        const result = own[0];
        const expected = {
            contentLearned: '반복문으로 같은 동작을 세 번 실행하는 방법을 연습했습니다. 시험용 예시입니다.',
            homework: '반복 횟수를 바꾸고 결과가 어떻게 달라지는지 확인해 봅니다.',
            attitude: '예시 속 가짜학생은 오류 메시지를 읽고 다시 시도했습니다.',
            understanding: '반복 횟수와 실행 결과의 관계를 설명하는 연습을 했습니다.',
            notes: '이 문서는 연결 검증용 예시이며 실제 수업 평가가 아닙니다.',
        };
        for (const [field, value] of Object.entries(expected)) if (result[field] !== value) throw new Error();
        if (JSON.stringify(result).includes('TEST_INTERNAL_ONLY') || JSON.stringify(result).includes('내부 메모')) throw new Error();
    } else if (own.length !== 0) throw new Error();
    stage = 'other-student-direct';
    const other = await readerExports.readFreshNotionFeedback({ ...student, id: '22222222-2222-4222-8222-222222222222' }, connection, { pageId: TEST_PAGE });
    if (other.length !== 0) throw new Error();
    stage = 'filtered-list';
    const list = await readerExports.readFreshNotionFeedback(student, connection);
    if (JSON.stringify(list) !== JSON.stringify(own)) throw new Error();
    console.log(JSON.stringify({ ok: true, mode, realReader: true, ownCount: own.length,
        otherStudentBlocked: true, listMatchesDirect: true,
        internalMemoExcluded: mode === '--published' ? true : null, calls, websiteSessionVerified: false }));
} catch {
    console.log(JSON.stringify({ ok: false, stage }));
    process.exitCode = 1;
} finally {
    key = '';
    globalThis.fetch = nativeFetch;
}
