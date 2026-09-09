// Node --require preload must use CommonJS for startup network isolation.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:"] }] */
const net = require('node:net');
if (process.env.PARENT_LOGOUT_LAB !== 'offline-only') throw new Error('Offline test only');
const allowed = host => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (!allowed(url.hostname)) throw new Error('External network blocked');
    return originalFetch(input, { ...options, redirect: 'error' });
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (typeof options === 'object' && options?.path) return connect.apply(this, args);
    if (typeof options === 'string' && !/^\d+$/.test(options)) return connect.apply(this, args);
    const host = typeof options === 'object' && options ? options.host : typeof args[1] === 'string' ? args[1] : 'localhost';
    if (host && !allowed(host)) throw new Error('External TCP blocked');
    return connect.apply(this, args);
};
