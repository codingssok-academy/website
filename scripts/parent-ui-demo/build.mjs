// Static-only artifact: no application server, environment file or credentials.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { build } = require('C:/Users/wkdal/AppData/Roaming/npm/node_modules/vercel/node_modules/esbuild');
const root = resolve(import.meta.dirname, '../..');
const target = 'C:/dev/codingssok-parent-ui-mobile-demo';
const out = resolve(target, '.vercel/output');
const publicDir = resolve(out, 'static');
mkdirSync(publicDir, { recursive: true });
const fakePdf = 'C:/dev/codingssok-parent-preview-check/tmp/pdfs/fake-parent-feedback.pdf';
assert(existsSync(fakePdf), 'Named fake PDF is required');
const result = await build({
    entryPoints: [resolve(import.meta.dirname, 'entry.tsx')], bundle: true, minify: true,
    outfile: resolve(publicDir, 'app.js'), platform: 'browser', format: 'iife', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, metafile: true,
    plugins: [{ name: 'isolated-demo-only', setup(b) {
        b.onResolve({ filter: /^@\/lib\/parent-client-auth$/ }, () => ({ path: 'fake-auth', namespace: 'demo' }));
        b.onResolve({ filter: /^@\/features\/growth-v2\/parent\/feedback-pdf-link$/ }, () => ({ path: 'fake-pdf', namespace: 'demo' }));
        b.onLoad({ filter: /.*/, namespace: 'demo' }, ({ path }) => ({ contents: path === 'fake-auth'
            ? `export const PARENT_STUDENT_KEY='codingssok-isolated-demo-student'; export const readAllowedStudentNames=()=>['가짜학생']; export const selectAllowedStudent=()=>{}; export const clearParentClientAuth=()=>{};`
            : `export const isProtectedFeedbackPdfLink=(url)=>url==='/fake-parent-feedback.pdf';`, loader: 'js' }));
    } }],
});
assert(Object.keys(result.metafile.inputs).every(p => !/supabase|notion|parent-client-auth\.ts|feedback-pdf-link\.ts/i.test(p)), 'Real data modules must not be bundled');
writeFileSync(resolve(publicDir, 'index.html'), `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>코딩쏙 학부모 피드백 · 가짜 자료 시험</title><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><noscript>화면 확인에는 자바스크립트가 필요합니다.</noscript><script src="/app.js" defer></script></body></html>`);
copyFileSync(fakePdf, resolve(publicDir, 'fake-parent-feedback.pdf'));
writeFileSync(resolve(publicDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
writeFileSync(resolve(out, 'config.json'), JSON.stringify({ version: 3, routes: [{ src: '/(.*)', headers: { 'Content-Security-Policy': csp, 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }, continue: true }, { handle: 'filesystem' }] }, null, 2));
const bundle = readFileSync(resolve(publicDir, 'app.js'), 'utf8');
assert(!/sb_secret_|supabase\.co|api\.notion\.com/.test(bundle), 'No live service address or secret');
writeFileSync(resolve(target, 'build-audit.json'), JSON.stringify({ source: 'src/app/parent/feedback/page.tsx', inputs: Object.keys(result.metafile.inputs), outputFiles: ['app.js','app.css','index.html','robots.txt','fake-parent-feedback.pdf'], network: 'connect-src none', fakeOnly: true }, null, 2));
console.log('PASS: isolated static build, fake-only modules, no live DB/service addresses; output: ' + target);
