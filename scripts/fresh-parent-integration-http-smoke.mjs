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
    server.setOfflineVisibility(true);
    const lookup = () => server.request('/api/parent/lookup?name=' + encodeURIComponent('가짜통합학생'), { headers: { cookie } });
    const published = await lookup(); assert.equal(published.status, 200);
    const body = await published.json(); assert.equal(body.totalFeedbacks, 1);
    assert.equal(body.feedbacks[0].contentLearned, '가짜 공개 수업');
    assert(!/TEST_INTERNAL_ONLY|내부 메모/.test(JSON.stringify(body)));
    server.setOfflineVisibility(false);
    const withdrawn = await lookup(); assert.equal(withdrawn.status, 200);
    assert.equal((await withdrawn.json()).totalFeedbacks, 0);
    console.log('PASS: real local HTTP login -> private 0 -> public 1 without internal memo -> withdrawn 0; all upstreams offline');
} finally { await server.stop(); }
