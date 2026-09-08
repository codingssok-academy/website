import assert from 'node:assert/strict';
import { startServer } from './fresh-parent-integration.mjs';
const server = await startServer({ databaseKey: 'offline-only-database', notionKey: 'offline-only-notion' }, true);
try {
    const login = await server.request('/api/parent/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '가짜통합학생', pin: '12345' }) });
    assert.equal(login.status, 200, await login.clone().text());
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const response = await server.request('/api/parent/lookup?name=' + encodeURIComponent('가짜통합학생'), { headers: { cookie } });
    assert.equal(response.status, 200); assert.equal((await response.json()).totalFeedbacks, 0);
    assert(server.notionCalls() > 0);
    console.log('PASS: isolated real Next HTTP login -> cookie -> guarded fake Notion; all upstreams offline');
} finally { await server.stop(); }
