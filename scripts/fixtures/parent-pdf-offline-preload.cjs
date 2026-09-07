// Test process only. Never require this file from application code or a deployment.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:"] }] -- Node --require needs synchronous built-in imports in this CommonJS test preload. */
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
if (process.env.FRESH_PDF_LAB !== 'offline-only' || process.env.VERCEL
    || process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:9') {
    throw new Error('Offline PDF fixture refused non-test configuration');
}
const pdf = fs.readFileSync(process.env.FRESH_PDF_FIXTURE);
const studentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const pageId = '33333333-3333-4333-8333-333333333333';
const databaseId = '11111111-1111-4111-8111-111111111111';
const fileId = '44444444-4444-4444-8444-444444444444';
const fileUrl = 'https://s3.us-west-2.amazonaws.com/secure.notion-static.com/fake/local-feedback.pdf?fake=offline';
let published = true;
process.on('message', message => {
    if (message?.type === 'pdf-fixture-publication' && typeof message.value === 'boolean') {
        published = message.value;
        process.send?.({ type: 'pdf-fixture-updated', value: published });
    }
});
function blocked() { throw new Error('Offline PDF check blocked unexpected outbound network'); }
http.request = blocked; http.get = blocked; https.request = blocked; https.get = blocked;
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
    const first = args[0];
    const options = Array.isArray(first) ? first[0] : first;
    if (typeof options === 'object' && options?.path) return connect.apply(this, args);
    if (typeof options === 'string' && !/^\d+$/.test(options)) return connect.apply(this, args);
    const host = typeof options === 'object' && options !== null ? options.host
        : (typeof args[1] === 'string' ? args[1] : 'localhost');
    if (host && !['localhost', '127.0.0.1', '::1'].includes(host)) blocked();
    return connect.apply(this, args);
};
const list = results => ({ object: 'list', results, has_more: false, next_cursor: null });
const rich = text => [{ plain_text: text }];
function page() {
    return { object: 'page', id: pageId, archived: false, in_trash: false,
        last_edited_time: published ? '2026-09-07T00:00:00.000Z' : '2026-09-07T01:00:00.000Z',
        parent: { type: 'database_id', database_id: databaseId }, properties: {
            '학생 ID': { type: 'rich_text', rich_text: rich(studentId) },
            '학생 이름': { type: 'rich_text', rich_text: rich('가짜학생') },
            '피드백 상태': { type: 'status', status: { name: '완료' } },
            '학부모 공개': { type: 'checkbox', checkbox: published },
            '피드백 날짜': { type: 'date', date: { start: '2026-09-07' } },
        } };
}
globalThis.fetch = async (input, options = {}) => {
    const value = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    const url = new URL(value);
    const method = options.method || input?.method || 'GET';
    if (url.origin === 'http://127.0.0.1:9' && url.pathname === '/rest/v1/students' && method === 'GET') {
        return Response.json([{ id: studentId, name: '가짜학생', status: 'active', auth_user_id: null,
            school: null, grade: null, class: null }]);
    }
    if (url.origin === 'https://api.notion.com') {
        if (url.pathname === `/v1/databases/${databaseId}/query` && method === 'POST') return Response.json(list([page()]));
        if (url.pathname === `/v1/pages/${pageId}` && method === 'GET') return Response.json(page());
        if (url.pathname === `/v1/blocks/${pageId}/children` && method === 'GET') return Response.json(list([
            { object: 'block', type: 'heading_2', heading_2: { rich_text: rich('배운 내용') } },
            { object: 'block', type: 'paragraph', paragraph: { rich_text: rich('가짜 PDF 표시 시험입니다. 실제 수업 기록이 아닙니다.') } },
            { object: 'block', type: 'heading_2', heading_2: { rich_text: rich('학부모 공개 첨부') } },
            { object: 'block', id: fileId, type: 'pdf', pdf: { type: 'file', file: { url: fileUrl }, caption: rich('가짜-PDF-표시시험.pdf') } },
        ]));
    }
    if (value === fileUrl && method === 'GET') {
        return new Response(pdf, { headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(pdf.length) } });
    }
    blocked();
};
