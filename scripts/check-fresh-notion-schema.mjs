// Local JSON metadata only. Never reads keys, environment files, Notion rows, or a URL.
import { readFileSync, statSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFreshNotionSchema } from './lib/fresh-notion-schema-check.mjs';

const args = process.argv.slice(2);
let file;
let expected;
if (args.length === 1 && args[0] === '--sample') {
    file = fileURLToPath(new URL('./fixtures/fresh-notion-schema.json', import.meta.url));
    expected = '11111111-1111-4111-8111-111111111111';
} else if (args.length === 4 && args[0] === '--schema' && args[2] === '--expected-db-id') {
    file = resolve(args[1]);
    expected = args[3];
} else {
    console.error('사용법: node scripts/check-fresh-notion-schema.mjs --sample');
    console.error('또는 --schema <로컬 JSON> --expected-db-id <별도로 확인한 시험 자료함 ID>');
    process.exitCode = 2;
}
if (file) {
    try {
        if (args[0] === '--schema' && /^(?:[a-z]+:\/\/|\\\\|\/\/)/i.test(args[1])) throw new Error('Local path required');
        if (extname(file).toLowerCase() !== '.json') throw new Error('JSON required');
        const stat = statSync(file);
        if (!stat.isFile() || stat.size > 65_536) throw new Error('Invalid input');
        const report = checkFreshNotionSchema(JSON.parse(readFileSync(file, 'utf8')), expected);
        console.log(JSON.stringify(report, null, 2));
        process.exitCode = report.schemaCompatible ? 0 : 1;
    } catch {
        // Do not echo paths, source JSON, third-party error text, or incidental secrets.
        console.error('검사하지 못했습니다. 64 KiB 이하의 로컬 JSON 구조 파일인지 확인해주세요. 원본 내용은 출력하지 않습니다.');
        process.exitCode = 2;
    }
}
