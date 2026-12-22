import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import * as esbuild from 'esbuild';

await import('../media/preview/graph.js');
const { shortNodeKey, splitEdgeId, edgeDirection, trace } = globalThis.DrawNextGraph;

const outdir = mkdtempSync(join(tmpdir(), 'drawnext-graph-test-'));
await esbuild.build({
  entryPoints: { dot: 'src/renderers/dotRenderer.ts', htmlExporter: 'src/export/htmlExporter.ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  outdir,
  outExtension: { '.js': '.mjs' },
  logLevel: 'silent',
});
process.on('exit', () => rmSync(outdir, { recursive: true, force: true }));
const { renderDotToSvgOffline } = await import(join(outdir, 'dot.mjs'));
const { buildInteractiveHtmlBundle } = await import(join(outdir, 'htmlExporter.mjs'));

test('shortNodeKey is stable across renders and keeps separators inside ids', () => {
  assert.equal(shortNodeKey('drawnext-mermaid-1-flowchart-A-0'), 'A');
  assert.equal(shortNodeKey('drawnext-mermaid-27-flowchart-A-3'), 'A');
  assert.equal(shortNodeKey('drawnext-offscreen-2-classId-My-Class-12'), 'My-Class');
  assert.equal(shortNodeKey('net.api'), 'net.api');
});

test('splitEdgeId resolves node ids that contain underscores', () => {
  const lookup = (ids) => (id) => (ids.includes(id) ? id : undefined);
  assert.deepEqual(splitEdgeId('L_a_b_c_0', lookup(['a_b', 'c'])), { from: 'a_b', to: 'c' });
  assert.deepEqual(splitEdgeId('L_a_b_c_0', lookup(['a', 'b_c'])), { from: 'a', to: 'b_c' });
  assert.equal(splitEdgeId('L_a_x_0', lookup(['a'])), null);
  assert.equal(splitEdgeId('edge0', lookup(['a'])), null);
});

test('edgeDirection reads a single arrow head as the direction', () => {
  assert.equal(edgeDirection(false, true), 'forward');
  assert.equal(edgeDirection(true, false), 'back');
  assert.equal(edgeDirection(true, true), 'both');
  assert.equal(edgeDirection(false, false), 'both');
});

test('trace separates upstream from downstream, follows full paths and survives cycles', () => {
  const edges = [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'd' },
    { from: 'a', to: 'sibling' },
  ];
  const direct = trace(edges, 'b', 'both', false);
  assert.deepEqual([[...direct.up], [...direct.down], direct.edges.size], [['a'], ['c'], 2]);

  const deep = trace(edges, 'b', 'both', true);
  assert.deepEqual([[...deep.up], [...deep.down]], [['a'], ['c', 'd']]);
  assert.ok(!deep.edges.has(edges[3]), 'a sibling of the start node is not on its path');

  assert.equal(trace(edges, 'b', 'down', true).up.size, 0);
  assert.equal(trace(edges, 'b', 'up', true).down.size, 0);

  const loop = trace([{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }], 'a', 'down', true);
  assert.deepEqual([[...loop.down], loop.edges.size], [['b'], 2]);
});

test('DOT edges name both endpoints so the preview can trace them', () => {
  const svg = renderDotToSvgOffline('digraph G { A -> B; "x&y" -> A }');
  assert.match(svg, /data-from="A"[^>]*data-to="B"/);
  assert.match(svg, /data-from="x&amp;y"[^>]*data-to="A"/);
});

test('HTML export leaves clicks on nodes and HUD buttons alone until a drag starts', () => {
  const html = buildInteractiveHtmlBundle({
    title: 'T',
    pages: [{ name: 'p', svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', steps: [] }],
    lang: 'en',
    defaultTheme: 'light',
  });
  const down = html.slice(html.indexOf('stage.onpointerdown'), html.indexOf('stage.onpointermove'));
  assert.ok(down.length > 0);
  assert.ok(!down.includes('setPointerCapture'), 'capturing on press would retarget the click');
  assert.ok(down.includes('#stepHud'), 'walkthrough buttons must not start a drag');
});
