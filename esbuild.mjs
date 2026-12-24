// Build script: bundles the extension host code and the Mermaid library for the webviews.
import * as esbuild from 'esbuild';
import { rmSync } from 'node:fs';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/**
 * Bundles Mermaid as one module that webviews import on first use. Splitting it by diagram type
 * was measured (`npm run bench`) and did not open previews any faster.
 */
async function buildMermaid() {
  rmSync('media/vendor', { recursive: true, force: true });
  await esbuild.build({
    stdin: { contents: "export { default } from 'mermaid';", resolveDir: '.', sourcefile: 'mermaid.js' },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    outfile: 'media/vendor/mermaid.js',
    logLevel: 'warning',
  });
}

const ctx = await esbuild.context({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  outfile: 'dist/extension.js',
  external: ['vscode'],
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
});

await buildMermaid();
if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
