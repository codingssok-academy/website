// Loaded BEFORE the live guard only during fake-key local HTTP tests.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:"] }] */
const net = require('node:net');
const fs = require('node:fs');
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (typeof first === 'object' && first?.path) return connect.apply(this, args);
    if (typeof first === 'string' && !/^\d+$/.test(first)) return connect.apply(this, args);
    const host = typeof first === 'object' && first !== null ? first.host : typeof args[1] === 'string' ? args[1] : 'localhost';
    if (host && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Offline socket blocked');
    return connect.apply(this, args);
};
if (process.env.SUPABASE_SERVICE_ROLE_KEY !== 'offline-only-database'
    || process.env.GROWTH_NOTION_API_KEY !== 'offline-only-notion') throw new Error('Fake keys required');
globalThis.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    const id = '11111111-1111-4111-8111-111111111111';
    if (url.origin === 'https://opcdcuedhwyuyhzaubpu.supabase.co') {
        if (url.pathname === '/rest/v1/students') return Response.json([{ id, name: '가짜통합학생', status: 'active', auth_user_id: null }]);
        if (url.pathname === '/rest/v1/rpc/codingssok_verify_student_access_code') {
            const body = JSON.parse(options.body);
            return Response.json(body.p_code === '12345' ? [{ student_id: id, student_status: 'active' }] : []);
        }
    }
    if (url.origin === 'https://api.notion.com') {
        const file = process.env.FRESH_OFFLINE_VISIBILITY_FILE;
        const visible = Boolean(file && fs.existsSync(file) && fs.readFileSync(file, 'utf8') === 'public');
        const rich = text => [{ plain_text: text }];
        const page = { object: 'page', id: '3d49bd0e-91c9-8161-99f7-ccf8656477a2', archived: false, in_trash: false,
            parent: { type: 'database_id', database_id: '34d4099d-c729-484f-b3dd-3fd8a345d811' }, last_edited_time: '2026-09-08T00:00:00Z',
            properties: { '학생 ID': { type: 'rich_text', rich_text: rich(id) },
                '피드백 상태': { type: 'status', status: { name: '완료' } }, '학부모 공개': { type: 'checkbox', checkbox: visible },
                '피드백 날짜': { type: 'date', date: { start: '2026-09-08' } } } };
        const list = results => Response.json({ object: 'list', results, has_more: false, next_cursor: null });
        if (url.pathname.endsWith('/query')) return list(visible ? [page] : []);
        if (url.pathname.includes('/pages/')) return Response.json(page);
        if (url.pathname.endsWith('/children')) {
            const block = (type, text) => ({ object: 'block', type, [type]: { rich_text: rich(text) } });
            return list([block('heading_2', '배운 내용'), block('paragraph', '가짜 공개 수업'),
                block('heading_2', '내부 메모'), block('paragraph', 'TEST_INTERNAL_ONLY_NEVER_SHOW'),
                block('heading_2', '학부모 안내'), block('paragraph', '가짜 공개 안내')]);
        }
    }
    throw new Error('Offline network request blocked');
};
