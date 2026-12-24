import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import * as esbuild from 'esbuild';

const outdir = mkdtempSync(join(tmpdir(), 'drawnext-refresh-test-'));
process.on('exit', () => rmSync(outdir, { recursive: true, force: true }));
const outfile = join(outdir, 'refreshPolicy.mjs');
await esbuild.build({ entryPoints: ['src/preview/refreshPolicy.ts'], bundle: true, format: 'esm', outfile, logLevel: 'silent' });
const { RefreshPolicy, IDLE_DELAY_MS } = await import(outfile);

function measured(ms) {
  const clock = { now: 1000 };
  const policy = new RefreshPolicy(() => clock.now);
  policy.renderStarted();
  policy.renderFinished(ms);
  return { clock, policy };
}

test('waits for a pause until the render cost is known, and for slow diagrams', () => {
  assert.deepEqual(new RefreshPolicy().next(undefined), { delay: IDLE_DELAY_MS, restart: true });
  assert.deepEqual(measured(800).policy.next(undefined), { delay: IDLE_DELAY_MS, restart: true });
});

test('fast diagrams refresh while typing, but rendering takes at most half of the time', () => {
  const { clock, policy } = measured(50);
  clock.now += 60;
  assert.deepEqual(policy.next(undefined), { delay: 40, restart: false });
  clock.now += 500;
  assert.deepEqual(policy.next(undefined), { delay: 0, restart: false });
});

test('the delay set by the user always wins', () => {
  assert.deepEqual(measured(50).policy.next(700), { delay: 700, restart: true });
  assert.deepEqual(measured(50).policy.next(0), { delay: 0, restart: true });
});

test('one slow render does not switch a fast diagram back to waiting, a slow cold start is forgotten', () => {
  const { policy } = measured(50);
  policy.renderFinished(400);
  assert.equal(policy.next(undefined).restart, false);
  const cold = measured(900).policy;
  cold.renderFinished(40);
  assert.equal(cold.next(undefined).restart, false);
  cold.reset();
  assert.equal(cold.next(undefined).restart, true);
});
