// Measures what a user waits for, inside a real VS Code with an isolated profile.
//   npm run bench                         this checkout
//   npm run bench -- ../other-checkout    another built checkout, to compare before and after
//   PLANTUML_JAR=/path/to/plantuml.jar    adds the local PlantUML measurements
// Keep the VS Code window visible: timers of a covered window are throttled.
import { runTests } from '@vscode/test-electron';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const here = import.meta.dirname;
const root = resolve(process.argv[2] ?? join(here, '../..'));
const sandbox = mkdtempSync(join(tmpdir(), 'drawnext-perf-'));
const workspace = join(sandbox, 'workspace');
mkdirSync(workspace);

const candidates = [process.env.VSCODE_PATH, '/Applications/Visual Studio Code.app/Contents/MacOS/Code'].filter(Boolean);
try {
  await runTests({
    vscodeExecutablePath: candidates.find((p) => existsSync(p)),
    extensionDevelopmentPath: root,
    extensionTestsPath: join(here, 'suite.cjs'),
    launchArgs: [
      workspace,
      '--disable-extensions',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      `--user-data-dir=${join(sandbox, 'user-data')}`,
      `--extensions-dir=${join(sandbox, 'extensions')}`,
    ],
    extensionTestsEnv: { DRAWNEXT_PERF_WORKSPACE: workspace, PLANTUML_JAR: process.env.PLANTUML_JAR },
  });
} catch (err) {
  console.error('Benchmark failed:', err);
  process.exitCode = 1;
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
