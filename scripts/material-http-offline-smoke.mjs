// Built Next route test; no real credentials, database or outbound traffic.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
const root = process.cwd();
const fixture = resolve(process.argv[2] || 'missing');
assert(fixture.endsWith('fake-parent-feedback.pdf') && existsSync(fixture));
assert(existsSync(resolve('.next/BUILD_ID')));
for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) assert(!existsSync(name), 'Environment files not allowed');
const env = { ...process.env };
for (const name of Object.keys(env)) if (/SUPABASE|SECRET|KEY|TOKEN|PASSWORD|NOTION|DATABASE|POSTGRES|REDIS|OPENAI|ANTHROPIC|VERCEL|AWS|GOOGLE|NEXT_PUBLIC/i.test(name)) delete env[name];
Object.assign(env, { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake-publishable-key-for-offline-responsive-build-only', SUPABASE_ACCESS_CODE_MODE: 'hashed', FRESH_PDF_LAB: 'offline-only', FRESH_PDF_FIXTURE: fixture, NODE_OPTIONS: `--require="${resolve('scripts/fixtures/material-http-offline-preload.cjs').replaceAll('\\', '/')}"` });
const child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', '3041'], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
child.stderr.on('data', chunk => process.stderr.write(chunk));
const base = 'http://127.0.0.1:3041/api/growth-v2/course-materials?course=fake&unit=one';
const session = { access_token: 'fake-offline-token', refresh_token: 'fake-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } };
const cookie = 'sb-127-auth-token=base64-' + Buffer.from(JSON.stringify(session)).toString('base64url');
let viewer;
function stop() { viewer?.close(); child.kill(); }
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });
process.on('exit', () => child.kill());
try {
    for (let n = 0; ; n++) {
        try { await fetch(base); break; } catch { assert(n < 30 && child.exitCode === null, 'Server startup failed'); await new Promise(r => setTimeout(r, 500)); }
    }
    const noSession = await fetch(base + '&file=1');
    assert.equal(noSession.status, 401);
    console.log('PASS: no browser session receives HTTP 401');
    const metadata = await fetch(base, { headers: { cookie } });
    assert.equal(metadata.status, 200, await metadata.clone().text());
    assert.equal((await metadata.json()).material.hasFile, true);
    const pdf = await fetch(base + '&file=1', { headers: { cookie } });
    assert.equal(pdf.status, 200, await pdf.clone().text());
    assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), readFileSync(fixture));
    assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    console.log('PASS: built route returns metadata and exact private PDF bytes');
    assert.equal(pdf.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(pdf.headers.get('content-security-policy'), "sandbox; default-src 'none'; base-uri 'none'; frame-ancestors 'self'");
    console.log('PASS: strict material security headers survive Next response handling');
    assert.equal((await fetch(base + '&file=1')).status, 401);
    console.log('PASS: removed session cookie blocks repeat PDF request; not a browser logout UI test');
    if (process.argv.includes('--browser')) {
        viewer = createServer(async (req, res) => {
            if (req.headers.host !== '127.0.0.1:3042') { res.writeHead(403).end(); return; }
            const url = new URL(req.url, 'http://127.0.0.1:3042');
            if (url.pathname === '/auth/v1/logout' && req.method === 'POST') {
                console.log('BROWSER_SDK_LOGOUT 204'); res.writeHead(204).end(); return;
            }
            if (req.method !== 'GET') { res.writeHead(403).end(); return; }
            if (url.pathname.startsWith('/rest/v1/')) {
                const single = String(req.headers.accept).includes('object');
                const data = url.pathname === '/rest/v1/students' ? { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: '가짜로그아웃학생', status: 'active', auth_user_id: session.user.id }
                    : url.pathname === '/rest/v1/user_progress' ? { xp: 0, level: 1, streak: 0 } : null;
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(single ? data : data ? [data] : [])); return;
            }
            if (url.pathname === '/app-start') {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': `${cookie}; SameSite=Strict; Path=/; Max-Age=600` });
                res.end(`<html><meta charset="utf-8"><script>localStorage.setItem('codingssok_user',JSON.stringify({id:'${session.user.id}',name:'가짜로그아웃학생',email:'fake@example.test',role:'student',level:1,xp:0,streak:0,joinedAt:'2026-09-09'}));localStorage.setItem('codingssok_role','student');location.replace('/dashboard/learning');</script></html>`); return;
            }
            if (url.pathname.startsWith('/_next/') || url.pathname.startsWith('/dashboard/learning') || url.pathname === '/login') {
                const upstream = await fetch('http://127.0.0.1:3041' + req.url, { headers: { cookie: req.headers.cookie || '' }, redirect: 'manual' });
                const headers = Object.fromEntries(upstream.headers);
                delete headers['content-length']; delete headers['content-encoding'];
                headers['content-security-policy'] = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; font-src 'self'; worker-src 'none'";
                headers['cache-control'] = 'no-store';
                res.writeHead(upstream.status, headers);
                if (/javascript|text\/html/.test(headers['content-type'] || '')) res.end((await upstream.text()).replaceAll('http://127.0.0.1:9', 'http://127.0.0.1:3042'));
                else res.end(Buffer.from(await upstream.arrayBuffer()));
                return;
            }
            if (url.pathname === '/pdf') {
                const response = await fetch(base + '&file=1', { headers: { cookie: req.headers.cookie || '' } });
                console.log(`BROWSER_PDF_RESPONSE ${response.status}`);
                res.writeHead(response.status, Object.fromEntries(response.headers));
                res.end(Buffer.from(await response.arrayBuffer())); return;
            }
            if (!['/', '/start', '/logout'].includes(url.pathname)) { res.writeHead(404).end(); return; }
            const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
            if (url.pathname === '/start') headers['Set-Cookie'] = `${cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=600`;
            if (url.pathname === '/logout') headers['Set-Cookie'] = 'sb-127-auth-token=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0';
            res.writeHead(200, headers);
            res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><title>가짜 자료 브라우저 검사</title><h1>가짜 자료 브라우저 검사</h1><p>운영 화면 아님 · 실제 개인정보 없음 · 쿠키 제거 시험</p><a href="/start">시험 세션 시작</a> | <a href="/logout">시험 세션 종료</a> | <a href="/pdf">PDF 직접 열기</a><iframe title="가짜 PDF" src="/pdf" style="width:95%;height:650px"></iframe></html>');
        });
        await new Promise(r => viewer.listen(3042, '127.0.0.1', r));
        console.log('BROWSER_READY http://127.0.0.1:3042/start — test cookie controls, not application logout UI');
        await new Promise(() => {});
    }
} finally { stop(); }
