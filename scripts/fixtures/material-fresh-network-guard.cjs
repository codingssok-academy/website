// Child Next test process only. No production hosts or redirects allowed.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:"] }] */
const net = require('node:net');
const host = 'opcdcuedhwyuyhzaubpu.supabase.co';
if (process.env.FRESH_MATERIAL_HTTP !== 'test-only' || process.env.VERCEL || process.env.NEXT_PUBLIC_SUPABASE_URL !== `https://${host}`) throw new Error('Test configuration required');
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.origin !== `https://${host}` && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Non-test network blocked');
    return originalFetch(input, { ...options, redirect: 'error' });
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (typeof options === 'object' && options?.path) return connect.apply(this, args);
    if (typeof options === 'string' && !/^\d+$/.test(options)) return connect.apply(this, args);
    const target = typeof options === 'object' && options ? options.host : typeof args[1] === 'string' ? args[1] : 'localhost';
    if (target && ![host, '127.0.0.1', 'localhost', '::1'].includes(target)) throw new Error('Non-test TCP blocked');
    return connect.apply(this, args);
};
