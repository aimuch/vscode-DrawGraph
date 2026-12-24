// Benchmark body, started by run.mjs. Prints one "BENCH" line per scenario: median [min–max] in ms.
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

const workspace = process.env.DRAWNEXT_PERF_WORKSPACE;
const jar = process.env.PLANTUML_JAR;
const file = (name) => vscode.Uri.file(path.join(workspace, name));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (command, ...args) => vscode.commands.executeCommand(command, ...args);
const setting = (key, value) =>
  vscode.workspace.getConfiguration('drawNext').update(key, value, vscode.ConfigurationTarget.Global);

let api;
const previewOf = (uri) => api.diagnostics.previews().find((p) => p.uri === uri.toString());

async function until(what, predicate, timeout = 20000) {
  const start = performance.now();
  while (performance.now() - start < timeout) {
    if (predicate()) return;
    await sleep(2);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}

async function timed(what, action, done) {
  const start = performance.now();
  await action();
  await until(what, done);
  return performance.now() - start;
}

function report(name, samples) {
  const sorted = [...samples].sort((a, b) => a - b).map(Math.round);
  console.log(`BENCH ${name.padEnd(44)} ${sorted[sorted.length >> 1]} [${sorted[0]}–${sorted[sorted.length - 1]}] n=${sorted.length}`);
}

const flowchart = (n) =>
  'flowchart TD\n' + Array.from({ length: n }, (_, i) => `  N${i}["Node ${i}"] --> N${(i * 7 + 1) % n}`).join('\n') + '\n';

async function openFile(name, text) {
  const uri = file(name);
  fs.writeFileSync(uri.fsPath, text);
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
  return doc;
}

const openPreview = (uri) =>
  timed('preview rendered', () => run('drawNext.preview.openToSide'), () => previewOf(uri)?.status.state === 'rendered');

async function closeAll() {
  await run('workbench.action.closeAllEditors');
  await until('previews closed', () => api.diagnostics.previews().length === 0);
}

async function replaceLine(doc, line, text) {
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, new vscode.Range(line, 0, line + 1, 0), `${text}\n`);
  await vscode.workspace.applyEdit(edit);
}

async function editLatency(doc, line, textOf, reps = 7) {
  const out = [];
  for (let i = 0; i < reps; i++) {
    const { count } = previewOf(doc.uri).status;
    out.push(await timed('edit shown', () => replaceLine(doc, line, textOf(i)), () => previewOf(doc.uri).status.count > count));
    await sleep(500);
  }
  return out;
}

let burst = 0;
/** Types 25 edits 80 ms apart; returns how often the preview kept up and how long the last edit took. */
async function typing(doc) {
  const stamps = [];
  burst++; // unchanged text is not rendered again
  let seen = previewOf(doc.uri).status.count;
  const watch = setInterval(() => {
    const { count } = previewOf(doc.uri).status;
    if (count > seen) stamps.push(performance.now());
    seen = count;
  }, 2);
  const start = performance.now();
  let last = 0;
  for (let i = 0; i < 25; i++) {
    last = performance.now();
    await replaceLine(doc, 1, `  N0["Typed ${burst}.${i}"] --> N1`);
    await sleep(Math.max(0, start + 80 * (i + 1) - performance.now()));
  }
  await sleep(4000);
  clearInterval(watch);
  return { during: stamps.filter((t) => t <= last).length, final: stamps[stamps.length - 1] - last };
}

async function mermaid() {
  await openFile('warm.mmd', flowchart(5));
  await openPreview(file('warm.mmd'));
  await closeAll();
  const opens = [];
  for (let i = 0; i < 6; i++) {
    const doc = await openFile(`open${i}.mmd`, flowchart(20));
    opens.push(await openPreview(doc.uri));
    await closeAll();
  }
  report('open preview, 20 nodes', opens);

  for (const n of [20, 100, 400]) {
    const doc = await openFile(`edit${n}.mmd`, flowchart(n));
    await openPreview(doc.uri);
    report(`single edit, ${n} nodes`, await editLatency(doc, 1, (i) => `  N0["Edit ${i}"] --> N1`));
    const bursts = [await typing(doc), await typing(doc), await typing(doc)];
    report(`typing, ${n} nodes: last edit shown after`, bursts.map((b) => b.final));
    report(`typing, ${n} nodes: updates in 2 s (count)`, bursts.map((b) => b.during));
    await closeAll();
  }

  // A preview tab that was hidden behind another tab and comes back.
  const doc = await openFile('hidden.mmd', flowchart(100));
  await openPreview(doc.uri);
  await sleep(600);
  const cover = file('cover.txt');
  fs.writeFileSync(cover.fsPath, 'cover');
  const reveals = [];
  for (let i = 0; i < 6; i++) {
    await vscode.window.showTextDocument(cover, { viewColumn: vscode.ViewColumn.Two, preview: true });
    await until('preview hidden', () => previewOf(doc.uri).phase === 'suspended');
    await sleep(300);
    const { count } = previewOf(doc.uri).status;
    reveals.push(
      await timed('preview back', () => run('workbench.action.previousEditorInGroup'), () => previewOf(doc.uri).status.count > count),
    );
    await sleep(700);
  }
  report('return to a hidden preview, 100 nodes', reveals);
  await closeAll();
}

async function plantUml() {
  await setting('plantuml.render', 'local');
  await setting('plantuml.jar', jar);
  const firsts = [];
  for (let i = 0; i < 4; i++) {
    const doc = await openFile(`first${i}.puml`, `@startuml\nclass A${i}\nA${i} --> B\n@enduml\n`);
    await sleep(2500); // the user looks at the source before opening the preview
    firsts.push(await openPreview(doc.uri));
    await closeAll();
  }
  report('PlantUML, first preview of a file', firsts);

  const pages = (tag) => ['one', 'two', 'three', 'four'].map((p) => `A -> B: ${p} ${tag}`).join('\nnewpage\n');
  const doc = await openFile('pages.puml', `@startuml\n${pages('x')}\n@enduml\n`);
  await openPreview(doc.uri);
  const { count } = previewOf(doc.uri).status;
  await replaceLine(doc, 1, 'A -> B: one y');
  await until('edit shown', () => previewOf(doc.uri).status.count > count);
  report('PlantUML, single edit', await editLatency(doc, 1, (i) => `A -> B: one ${i}`, 5));
  await closeAll();
}

async function explorer() {
  const dir = path.join(workspace, 'many');
  fs.mkdirSync(dir);
  for (let i = 0; i < 300; i++) {
    fs.writeFileSync(path.join(dir, `d${i}.puml`), `@startuml\n${'A -> B\n'.repeat(200)}@enduml\n@startuml\nA->B\n@enduml\n`);
    fs.writeFileSync(path.join(dir, `m${i}.md`), `# Doc\n${'text line\n'.repeat(400)}\`\`\`mermaid\nflowchart LR\nA-->B\n\`\`\`\n`);
  }
  await sleep(2000);
  const scan = async () => {
    const start = performance.now();
    await api.diagnostics.diagramExplorer();
    return performance.now() - start;
  };
  const rescans = [];
  await scan();
  for (let i = 0; i < 6; i++) {
    fs.appendFileSync(path.join(dir, `d${i}.puml`), "' touched\n");
    await sleep(800);
    rescans.push(await scan());
  }
  report('diagram list after saving one of 600 files', rescans);
}

exports.run = async function run() {
  api = await vscode.extensions.getExtension('drawnext.drawnext').activate();
  await mermaid();
  await explorer();
  if (jar) await plantUml();
};
