import { createServer } from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

test('owner form preserves same-origin POST provenance without sharing cross-origin referrers', async () => {
    const received = [];
    const server = createServer((req, res) => {
        if (req.method === 'POST') {
            received.push(req.headers.origin);
            res.end('Done');
            return;
        }
        res.setHeader('Content-Type', 'text/html');
        res.setHeader('Referrer-Policy', req.url === '/old' ? 'no-referrer' : 'same-origin');
        res.end('<form method="post" action="/submit"><button>Submit fake form</button></form>');
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage();
        for (const path of ['/old', '/new']) {
            await page.goto(base + path);
            await Promise.all([page.waitForURL('**/submit'), page.getByRole('button').click()]);
        }
        assert.equal(received[0], 'null');
        assert.equal(received[1], base);
    } finally { await browser.close(); server.close(); }
});
