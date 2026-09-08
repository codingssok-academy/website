// Read-only static inventory. Never reads env files, connects to a DB, or applies SQL.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const definitions = { table: new Set(), rpc: new Set() };
for (const name of readdirSync(join(root, 'supabase/fresh-start')).filter(n => /^\d+.*\.sql$/.test(n))) {
    const sql = readFileSync(join(root, 'supabase/fresh-start', name), 'utf8');
    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_0-9]+)/gi)) definitions.table.add(m[1]);
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.([a-z_0-9]+)/gi)) definitions.rpc.add(m[1]);
}
const references = [];
const review = [];
function visitDirectory(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, item.name);
        if (item.isDirectory()) { if (item.name !== '__tests__') visitDirectory(path); continue; }
        if (!/\.tsx?$/.test(item.name) || /\.(test|spec)\./.test(item.name)) continue;
        const content = readFileSync(path, 'utf8');
        const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
        function visit(node) {
            if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
                const method = node.expression.name.text;
                if (method === 'from' || method === 'rpc') {
                    const receiver = node.expression.expression.getText(source);
                    // Array.from/Buffer.from are not database calls.
                    if (!['Array', 'Buffer', 'Uint8Array'].includes(receiver)) {
                        const arg = node.arguments[0];
                        const location = { file: relative(root, path).replaceAll('\\', '/'), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 };
                        if (arg && ts.isStringLiteralLike(arg)) {
                            const kind = method === 'rpc' ? 'rpc' : /\.storage$/.test(receiver) ? 'storage' : 'table';
                            references.push({ kind, name: arg.text, ...location, declaredInFreshSql: definitions[kind]?.has(arg.text) ?? null });
                        } else review.push({ ...location, reason: 'dynamic argument or receiver requires manual review' });
                    }
                }
            }
            ts.forEachChild(node, visit);
        }
        visit(source);
    }
}
visitDirectory(join(root, 'src'));
const unique = kind => [...new Set(references.filter(r => r.kind === kind).map(r => r.name))].sort();
const missing = kind => unique(kind).filter(name => !definitions[kind].has(name)).map(name => ({ name, files: [...new Set(references.filter(r => r.kind === kind && r.name === name).map(r => r.file))] }));
console.log(JSON.stringify({ mode: 'static-only-no-network', caveat: 'Syntactic references, not reachability or live schema proof. Legacy branches, constants, raw SQL and dynamic calls require review.', declaredTables: [...definitions.table].sort(), declaredRpcCount: definitions.rpc.size, referencedTableCount: unique('table').length, referencedRpcCount: unique('rpc').length, tablesNotDeclared: missing('table'), rpcsNotDeclared: missing('rpc'), storage: unique('storage'), dynamicReview: review, references }, null, 2));
