// Loaded BEFORE the live guard only during fake-key local HTTP tests.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:"] }] */
const net = require('node:net');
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
    if (url.origin === 'https://api.notion.com' && url.pathname.endsWith('/query')) return Response.json({ object: 'list', results: [], has_more: false, next_cursor: null });
    throw new Error('Offline network request blocked');
};
