// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(resolve('package-lock.json'), 'utf8'));

// Pins reviewed for the September 2026 release. A dependency update must change
// this contract deliberately rather than silently reverting the security patch.
describe('security release dependency contract', () => {
    it.each([
        ['next', '16.3.3', 'dependencies'],
        ['react', '19.2.6', 'dependencies'],
        ['react-dom', '19.2.6', 'dependencies'],
        ['sharp', '0.35.4', 'devDependencies'],
        ['eslint-config-next', '16.3.3', 'devDependencies'],
    ])('%s uses the reviewed version in source, lock and installation', (name, version, section) => {
        expect(manifest[section][name]).toBe(version);
        expect(lock.packages[''][section][name]).toBe(version);
        expect(lock.packages[`node_modules/${name}`].version).toBe(version);
        const installed = JSON.parse(readFileSync(resolve('node_modules', name, 'package.json'), 'utf8'));
        expect(installed.version).toBe(version);
    });

    it('Monaco resolves the patched sanitizer without changing the editor version', () => {
        const fromMonaco = createRequire(resolve('node_modules/monaco-editor/package.json'));
        const sanitizerPath = fromMonaco.resolve('dompurify');
        expect(sanitizerPath).not.toContain(`${resolve('node_modules/monaco-editor/node_modules')}`);
        expect(lock.packages['node_modules/dompurify'].version).toBe('3.4.15');
        expect(manifest.overrides['monaco-editor'].dompurify).toBe('3.4.15');
    });

    it('pins the patched lodash release for the existing C++ interpreter', () => {
        expect(manifest.overrides.lodash).toBe('4.18.1');
        expect(lock.packages['node_modules/lodash'].version).toBe('4.18.1');
    });

    it('the C++ interpreter still runs a simple arithmetic program', () => {
        const requireFromProject = createRequire(resolve('package.json'));
        const interpreter = requireFromProject('JSCPP');
        let output = '';
        interpreter.run('#include <stdio.h>\nint main(){ printf("%d", 3 + 4); return 0; }', '', {
            stdio: { write: (chunk: string) => { output += chunk; } },
        });
        expect(output.trim()).toBe('7');
    });
});
