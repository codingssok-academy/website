// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { checkFreshNotionSchema } from '../../../../scripts/lib/fresh-notion-schema-check.mjs';
import fixture from '../../../../scripts/fixtures/fresh-notion-schema.json';

const expectedId = fixture.database.id;
const copy = () => structuredClone(fixture);
const inspect = (value: unknown) => checkFreshNotionSchema(value, expectedId);
describe('offline fresh Notion schema preflight', () => {
    it('accepts the compatible fake schema but never claims the connection is verified', () => {
        const report = inspect(fixture);
        expect(report).toMatchObject({ mode: 'offline-schema-only', schemaCompatible: true, connectionVerified: false, issues: [] });
        expect(report.remainingChecks).toHaveLength(4);
    });
    it('normalizes UUID formatting without accepting arbitrary URLs', () => {
        expect(checkFreshNotionSchema(fixture, expectedId.replaceAll('-', '').toUpperCase()).schemaCompatible).toBe(true);
        expect(checkFreshNotionSchema(fixture, 'https://notion.invalid/' + expectedId).schemaCompatible).toBe(false);
    });
    it.each([undefined, null, [], {}, 'secret-looking-source', 2])('rejects malformed envelope %#', value => {
        expect(inspect(value).schemaCompatible).toBe(false);
    });
    it.each(['', 'not-an-id', undefined, '22222222-2222-4222-8222-222222222222'])('requires independent expected database identity: %s', id => {
        expect(checkFreshNotionSchema(fixture, id).schemaCompatible).toBe(false);
    });
    it.each(['2025-09-03', '', undefined])('does not silently migrate API version: %s', version => {
        expect(inspect({ ...fixture, notionVersion: version }).issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'API_VERSION_MISMATCH' })]));
    });
    it.each([
        { object: 'page' }, { id: 'invalid' }, { archived: true }, { archived: undefined }, { in_trash: true }, { in_trash: 'false' }, { data_sources: [] },
    ])('rejects inactive, mismatched, or unsupported database metadata %#', change => {
        expect(inspect({ ...fixture, database: { ...fixture.database, ...change } }).schemaCompatible).toBe(false);
    });
    it.each(['학생 ID', '피드백 상태', '학부모 공개', '피드백 날짜'] as const)('rejects missing and mistyped %s', name => {
        const altered = copy();
        const props = altered.database.properties as Record<string, unknown>;
        delete props[name];
        expect(inspect(altered).issues).toEqual(expect.arrayContaining([expect.objectContaining({ field: name, code: 'PROPERTY_MISMATCH' })]));
        props[name] = { ...fixture.database.properties[name], type: 'select' };
        expect(inspect(altered).schemaCompatible).toBe(false);
    });
    it('requires exact field names, property objects and unique property IDs', () => {
        const badName = copy(); badName.database.properties['학생 ID'].name = '학생ID';
        expect(inspect(badName).schemaCompatible).toBe(false);
        const duplicate = copy(); duplicate.database.properties['학생 ID'].id = duplicate.database.properties['학부모 공개'].id;
        expect(inspect(duplicate).schemaCompatible).toBe(false);
        const badTypeBody = copy();
        Object.assign(badTypeBody.database.properties['학부모 공개'], { checkbox: true });
        expect(inspect(badTypeBody).schemaCompatible).toBe(false);
    });
    it.each(['Done', '완료 ', '작성 완료'])('does not accept a merely similar completion label: %s', name => {
        const altered = copy(); altered.database.properties['피드백 상태'].status.options[1].name = name;
        expect(inspect(altered).issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'COMPLETED_STATUS_MISSING' })]));
    });
    it('rejects duplicate completion options and a missing title', () => {
        const altered = copy(); const options = altered.database.properties['피드백 상태'].status.options;
        options.push({ ...options[1] }); expect(inspect(altered).schemaCompatible).toBe(false);
        const noTitle = copy(); delete (noTitle.database.properties as Record<string, unknown>)['기록 제목'];
        expect(inspect(noTitle).issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'TITLE_PROPERTY_INVALID' })]));
    });
    it('does not echo unknown private fields or mutate its input or fetch anything', () => {
        const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
        try {
            const input = { ...copy(), apiKey: 'never-echo-this-key', database: { ...copy().database, title: [{ plain_text: 'private-title-do-not-echo' }] } };
            const before = JSON.stringify(input); const result = JSON.stringify(inspect(input));
            expect(result).not.toContain('never-echo'); expect(result).not.toContain('private-title');
            expect(result).not.toContain(expectedId); expect(JSON.stringify(input)).toBe(before); expect(fetchMock).not.toHaveBeenCalled();
        } finally { vi.unstubAllGlobals(); }
    });
    it('runs the sample CLI without inheriting real Notion or database settings', () => {
        const result = spawnSync(process.execPath, [resolve('scripts/check-fresh-notion-schema.mjs'), '--sample'], {
            encoding: 'utf8', timeout: 5000, windowsHide: true,
            env: { NODE_ENV: 'test', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
                GROWTH_NOTION_API_KEY: 'never-use-environment-key', DATABASE_URL: 'never-connect-to-this' },
        });
        expect(result.status).toBe(0); expect(JSON.parse(result.stdout)).toMatchObject({ schemaCompatible: true, connectionVerified: false });
        expect(result.stdout + result.stderr).not.toContain('never-use');
    });
    it('rejects URL input and unknown CLI flags without echoing source values', () => {
        const result = spawnSync(process.execPath, [resolve('scripts/check-fresh-notion-schema.mjs'), '--url', 'https://notion.invalid/private-token'],
            { encoding: 'utf8', timeout: 5000, windowsHide: true });
        expect(result.status).toBe(2); expect(result.stdout + result.stderr).not.toContain('private-token');
    });
    it('rejects a UNC network share before filesystem access', () => {
        const result = spawnSync(process.execPath, [resolve('scripts/check-fresh-notion-schema.mjs'),
            '--schema', '\\\\invalid.local\\private-share\\schema.json', '--expected-db-id', expectedId],
            { encoding: 'utf8', timeout: 5000, windowsHide: true });
        expect(result.status).toBe(2);
        expect(result.stdout + result.stderr).not.toContain('private-share');
    });
});
