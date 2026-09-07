// Local test only. All upstream data is fake; never include as a deployment preload.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:"] }] */
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
if (process.env.FRESH_LOGIN_LAB !== 'offline-only' || process.env.VERCEL
    || process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:9') throw new Error('Offline configuration required');
function blocked() { throw new Error('Unexpected network request blocked by offline test'); }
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
const sid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const pid = '33333333-3333-4333-8333-333333333333';
const db = '11111111-1111-4111-8111-111111111111';
let published = true;
let active = true;
let notionCalls = 0;
process.on('message', message => {
    if (message?.type !== 'login-fixture') return;
    if (typeof message.published === 'boolean') published = message.published;
    if (typeof message.active === 'boolean') active = message.active;
    process.send?.({ type: 'login-fixture-state', published, active, notionCalls });
});
const list = results => ({ object: 'list', results, has_more: false, next_cursor: null });
const rich = value => [{ plain_text: value }];
const block = (type, text) => ({ object: 'block', type, [type]: { rich_text: rich(text) } });
function page() {
    return { object: 'page', id: pid, archived: false, in_trash: false,
        parent: { type: 'database_id', database_id: db }, last_edited_time: '2026-09-08T00:00:00Z',
        properties: { '학생 ID': { type: 'rich_text', rich_text: rich(sid) },
            '피드백 상태': { type: 'status', status: { name: '완료' } },
            '학부모 공개': { type: 'checkbox', checkbox: published },
            '피드백 날짜': { type: 'date', date: { start: '2026-09-08' } } } };
}
globalThis.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    const method = options.method || input?.method || 'GET';
    if (url.origin === 'http://127.0.0.1:9') {
        if (url.pathname === '/rest/v1/rpc/codingssok_verify_student_access_code' && method === 'POST') {
            const body = JSON.parse(options.body);
            return Response.json(body.p_student_name === '가짜학생' && body.p_purpose === 'parent_access'
                && body.p_code === '12345' && active ? [{ student_id: sid, student_status: 'active', auth_user_id: null }] : []);
        }
        if (url.pathname === '/rest/v1/students' && method === 'GET') {
            const id = url.searchParams.get('id');
            const matches = id === `eq.${sid}` || id === `in.(${sid})`;
            return Response.json(matches ? [{ id: sid, name: '가짜학생', status: active ? 'active' : 'deactivated',
                auth_user_id: null, school: null, grade: null, class: null }] : []);
        }
    }
    if (url.origin === 'https://api.notion.com') {
        notionCalls++;
        if (url.pathname === `/v1/databases/${db}/query` && method === 'POST') return Response.json(list([page()]));
        if (url.pathname === `/v1/pages/${pid}` && method === 'GET') return Response.json(page());
        if (url.pathname === `/v1/blocks/${pid}/children` && method === 'GET') return Response.json(list([
            block('heading_2', '배운 내용'), block('paragraph', '가짜 로그인 연계 수업'),
            block('heading_2', '내부 메모'), block('paragraph', 'INTERNAL_NEVER_RETURN'),
            block('heading_2', '학부모 안내'), block('paragraph', '가짜 공개 안내'),
        ]));
    }
    blocked();
};
