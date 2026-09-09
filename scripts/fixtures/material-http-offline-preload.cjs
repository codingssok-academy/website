// Offline upstream fixtures only; never load in a deployment.
/* eslint @typescript-eslint/no-require-imports: ["error", { "allow": ["^node:", "^\\./parent-pdf-offline-preload\\.cjs$"] }] */
require('./parent-pdf-offline-preload.cjs');
const pdf = require('node:fs').readFileSync(process.env.FRESH_PDF_FIXTURE);
const fallback = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.origin !== 'http://127.0.0.1:9') return fallback(input, options);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', aud: 'authenticated', role: 'authenticated' });
    if (url.pathname === '/rest/v1/unit_materials') return Response.json({ teacher_message: 'Fake lesson', storage_path: 'fake/material.pdf', original_name: 'fake.pdf', mime_type: 'application/pdf' });
    if (['/storage/v1/object/authenticated/growth-course-materials/fake/material.pdf', '/storage/v1/object/growth-course-materials/fake/material.pdf'].includes(url.pathname)) return new Response(pdf, { headers: { 'Content-Type': 'application/pdf' } });
    return fallback(input, options);
};
