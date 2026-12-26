import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { buildThree } from '../../_tools/build-three.js';

test('the committed three.js bundle and license come from the locked dependency', async () => {
    for (const [name, expected] of Object.entries(await buildThree())) {
        const file = new URL('../../assets/js/vendor/' + name, import.meta.url);
        const actual = await readFile(file, 'utf8');
        // A diff of the entire minified library obscures the useful error.
        assert.ok(actual === expected, name + ' is stale. Run npm run build:three.');
    }
});

test('the renderer imports only exports present in the shipped three.js build', async () => {
    // Exercise the GPU-only import graph even on runners without WebGL.
    const js = resolve(import.meta.dirname, '../../assets/js');
    await build({
        entryPoints: [resolve(js, 'beach/render/main.js')],
        alias: { three: resolve(js, 'vendor/three.min.js') },
        bundle: true,
        format: 'esm',
        write: false,
        logLevel: 'silent',
        logOverride: { 'import-is-undefined': 'error' }
    });
});
