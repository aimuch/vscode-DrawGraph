# Changelog

## Unreleased

- **Renamed DrawGraph → DrawNext**: The extension ID is now `drawnext.drawnext`, and all settings and commands moved from `drawGraph.*` to `drawNext.*`. VS Code installs it as a new extension: uninstall the old DrawGraph extension and re-apply custom settings and keybindings under the `drawNext.*` names. Existing workspace files `.vscode/drawgraph-ai.md` and `.vscode/drawgraph-library.xml` are still picked up as fallbacks.
- **Unified webview design system**: New shared `media/shared/tokens.css` maps shadcn-style semantic roles (background, muted, accent, popover, ring, destructive…) and an Ingot radius/elevation scale onto the active VS Code theme, so every panel stays native in light, dark and high-contrast themes.
- **Icon toolbar for Diagram Preview**: Inline Ingot stroke icons, a joined zoom button group, toggle states with tinted accents, and labels that collapse progressively into icon-only buttons on narrow panels.
- **Keyboard-accessible Export menu**: Icons per format, `↑`/`↓`/`Home`/`End` roving focus, `Esc` to close and return focus, and open-from-keyboard via `↓`.
- **Refined floating surfaces**: Glass find bar with focus ring, pill-shaped walkthrough HUD with play/stop icon states, presentation HUD, framed minimap, destructive-style syntax error alert and a proper empty state.
- **AI Diagram Studio polish**: Segmented mode tabs, gradient brand mark, provider status dot, card-style starter prompts with staggered entrance, composer card with focus ring and keyboard hint, icon action buttons with success feedback, spinner status banner and severity-coded findings.
- **Visual Diff polish**: Segmented mode switcher with icons, grouped file queue and zoom controls, color-coded Before/After badges, dotted canvas and a larger swipe handle.
- **Settings drawer & draw.io loader**: Smoother drawer easing, segmented controls with raised selection, section dividers, focus rings on inputs, and an iconified load-error state.

## 0.6.0

- **D2 (`.d2`) Modern Architecture Diagram Language Support**: Full first-class support for D2 (`syntaxes/d2.tmLanguage.json`, language configuration, snippets, zero-dependency offline container/node/edge/SQL-table SVG renderer + optional local `d2` CLI via `drawNext.d2.path`), integrated across live preview, Markdown ```` ```d2 ```` fences, Document Outline, static linter, Diagram Explorer, Visual Diff, AI Diagram Studio, and `DrawNext: New D2 Architecture Diagram`.
- **Mermaid Hand-Drawn Whiteboard Look (`drawNext.mermaid.look`)**: Toggle between `classic` crisp geometry and `handDrawn` rough whiteboard sketch style in VS Code Settings or the slide-in Settings Drawer across Diagram Preview, Markdown preview, Visual Diff, and AI Diagram Studio.
- **Step-by-Step Architecture Walkthrough Playback**: Annotate Mermaid (`%% step 1: ...`), PlantUML (`' step 1: ...`), DOT (`// step 1: ...`), or D2 (`# step 1: ...`) diagrams to play back ordered narrative steps with `←` / `→` arrow keys, auto-play, and node spotlight dimming in both **Diagram Preview** and **Standalone Interactive HTML Exports**.
- **AI Diagram Studio v0.6 Upgrades**:
  - **Multi-Turn Version History Timeline**: Clickable `v1 · v2 · v3` version pills with instant **Diff vN-1 ↔ vN** in Visual Diff.
  - **Workspace AI Style Guide Injection**: Automatically reads `.vscode/drawnext-ai.md` (or `drawnext-ai.md`) in trusted workspaces (`DrawNext: Create Workspace AI Diagram Style Guide`).
  - **Draw.io Single-Page Precision AI Modification**: Select a specific `<diagram>` page in multi-page `.drawio` files, send only that page to AI, and splice updates back without disturbing other pages.
  - **Preview Zoom/Fit Controls & Cross-Format AI Re-draw**: Scale previews (`−` / `100%` / `+` / `Fit`) and convert/re-draw diagrams across formats inside AI Studio.
- **VS Code Chat Participant (`@drawnext`)**: Invoke `@drawnext` directly inside VS Code Chat with `/gen`, `/fix`, `/review`, and `/impact` commands (runtime feature-detected for VS Code 1.85+ compatibility).
- **Workspace Cross-Diagram Node Search (`DrawNext: Search Nodes Across Workspace Diagrams…`)**: Search nodes and labels across all workspace `.drawio`, `.mmd`, `.puml`, `.dot`, `.wavedrom`, `.d2`, and `.md` diagrams with instant jump-to-file/page/line and preview highlighting, plus a `$(search)` action in the Diagrams Explorer title bar.
- **Architecture Drift Detection (`DrawNext: Check Architecture Drift`)**: Compare codebase modules/classes against diagram tokens and links to detect undocumented code items and stale diagram references, with a one-click **`✨ Sync Missing Nodes with AI`** action.
- **Git Diff / PR Architecture Impact Diagram (`DrawNext: Generate Git Diff / PR Impact Diagram…`)**: Analyze `git diff --name-status` + workspace imports to render color-coded Added/Modified/Deleted files and 1-hop downstream impacted dependents in Mermaid, D2, or Draw.io.
- **Markdown One-Click Publish Compiler (`DrawNext: Compile Markdown for Publish`)**: Batch-render all diagram code fences (`mermaid`, `plantuml`, `dot`, `wavedrom`, `d2`) and local `.drawio` links in a `.md` file into static `.svg`/`.png` assets (`<doc>.assets/`) and emit a portable `<doc>.published.md`.
- **Diagrams-as-Code CI Workflow Scaffolder (`DrawNext: Scaffold Diagrams-as-Code GitHub Actions CI Workflow`)**: Generate `.github/workflows/drawnext-check.yml` + zero-dependency `.github/scripts/drawnext-ci-check.mjs` to validate diagram syntax and links in CI.

## 0.5.0

- **Multi-Provider AI Engine & OS Keychain SecretStorage (`src/ai/aiProviders.ts`)**: Added first-class support for **VS Code Built-in LM (`vscode.lm`)**, **DeepSeek**, **Kimi (Moonshot)**, **Doubao (Volcengine Ark)**, **Qwen (DashScope)**, **OpenAI**, **Ollama**, **Magpie Gateway** (auto-discovering `~/.config/magpie/gateway.json`), **CC Switch Gateway**, and **OpenAI Compatible** endpoints, with `GET /models` auto-discovery (`DrawNext: Discover Available AI Models…`), SSE streaming + `<think>` reasoning-tag filtering, per-host privacy consent, `machine`-scoped configuration hardening, and API keys stored exclusively in `vscode.SecretStorage`.
- **Interactive AI Diagram Studio (`DrawNext: Open AI Diagram Studio`)**: Side-by-side conversational diagramming workbench across all 5 formats (**Mermaid**, **Draw.io**, **PlantUML**, **Graphviz DOT**, **WaveDrom**) with 5 specialized modes (**Generate**, **Modify**, **Optimize** with 5 presets `layout`/`style`/`simplify`/`resilience`/`translate`, **Fix Syntax**, and **Explain & Architecture Review** with `[HIGH]`/`[MEDIUM]`/`[LOW]`/`[INFO]` findings cards), optional active-editor/selection code context, live rendered SVG preview, and one-click **Apply to Active Diagram** (preserving native Undo on text diagrams and live-updating open `.drawio`/`.drawio.svg`/`.drawio.png` editors).
- **In-Memory Before ↔ After Visual Diff Preview for AI Edits**: Preview AI-proposed diagram modifications in Side-by-Side, Swipe, or Onion/Pixel Diff mode (`VisualDiffManager.openInMemoryComparison`) before applying them to your file.
- **One-Click AI Syntax Auto-Repair & Editor Integrations**: Wired `DrawNext: Fix Diagram Syntax with AI` into VS Code's lightbulb **Quick Fix (`CodeActionProvider`)** on diagram diagnostics AND an inline **`✨ Fix with AI`** button inside the Diagram Preview error banner, plus editor selection context menu (`Generate Diagram from Selection with AI…`), CodeLens (`$(sparkle) AI Studio`), Quick Menu, and full Settings Drawer AI configuration (`中 / EN`).

## 0.4.0

- **Broken Code-Link Diagnostics & Refactor-Aware Path Sync (`DrawNext: Audit Broken Diagram Code Links`)**: Automatically flags missing local file references inside diagrams in the VS Code **Problems** panel with one-click Quick Fixes to relocated files, and listens to `workspace.onDidRenameFiles` (`drawNext.codeLinks.syncOnFileRename`) to rewrite relative file paths across `.drawio`, `.drawio.svg`, `.mmd`, `.puml`, and `.md` diagrams when source files move.
- **Live Editor Cursor & Debugger Stack Sync (`drawNext.preview.syncWithCodeCursor`)**: Moving the cursor through source classes/functions or pausing on a stack frame in the VS Code debugger automatically highlights and centers matching architecture nodes in open Diagram Previews and updates the Draw.io Code-Link status indicator.
- **WaveDrom (`.wavedrom`, `.wave.json`) & Graphviz DOT (`.dot`, `.gv`) Native Offline Support**: Zero-dependency TypeScript engines for WaveDrom digital timing waveforms (`signal`), BitField hardware register tables (`reg`), and Graphviz DOT clustered DAGs (with optional local `dot -Tsvg` CLI acceleration), integrated across live preview, Markdown ```` ```wavedrom ```` / ```` ```dot ```` fences, Document Outline, static diagnostics, Visual Diff, and SVG/PNG/PDF/HTML export.
- **OpenAPI / Protobuf / Prisma Schema Generators (`DrawNext: Generate Diagram from OpenAPI / Proto / Prisma…`)**: Convert OpenAPI 3.x / Swagger 2.0 (`YAML` or `JSON`), Protocol Buffers (`.proto` services & messages), and Prisma (`schema.prisma` models & `@relation` foreign keys) into **Mermaid**, **PlantUML**, or editable **Draw.io** diagrams.
- **Docker Compose & GitHub Actions Topology Generators (`DrawNext: Generate Topology from Docker Compose / GitHub Actions…`)**: Visualize `docker-compose.yml` services, ports, networks, volumes, and `depends_on` edges, or `.github/workflows/*.yml` trigger-to-job `needs` DAG pipelines.
- **Draw.io → Mermaid / PlantUML Reverse Conversion (`Convert Draw.io Diagram to Mermaid` / `PlantUML`)**: Completes full bidirectional format conversion by extracting `<mxfile>` vertices, swimlane/group containers, shape semantics (`rhombus`, `cylinder3`, `ellipse`, `umlActor`), and labeled/dashed edges back into structured Mermaid or PlantUML text.
- **Standalone Interactive HTML Presentation Export (`DrawNext: Export Diagram as Interactive HTML…`)**: Package single or multi-page diagrams into a self-contained, zero-network `.html` file with multi-page tabs, cursor-anchored wheel zoom, drag pan, minimap, live node search, Light/Dark/Grid themes, and Spotlight + Laser Pointer presentation mode.
- **Code Comment & Markdown Hover Thumbnails + Explorer Drag-and-Drop**: Hovering over diagram paths in source code comments (`@see docs/arch.drawio`) or Markdown displays rendered inline SVG/PNG thumbnails with one-click `Open Diagram` and `Visual Diff` actions; dragging diagrams from the **Diagrams** Explorer tree into `.md` inserts clean relative Markdown image/file references.
- **Branch-Level Batch Visual Diagram Review & Workspace Library Auto-Mount**: Compare all modified diagrams against any Git branch or commit (`DrawNext: Review All Modified Diagrams vs Branch…`) with an in-toolbar `◀ 1/N ▶` file switcher, and automatically mount `.vscode/drawnext-library.xml` into Draw.io (`DrawNext: Create Workspace Shape Library`).

## 0.3.0

- **Git Visual Diagram Diff (`DrawNext: Visual Diagram Diff vs Git HEAD` & `Compare Two Diagram Files Visually…`)**: Interactive visual diff viewer for `.drawio`, `.drawio.svg`, `.drawio.png`, `.mmd`, and `.puml` files from the Source Control (SCM) context menu or editor toolbar, featuring baseline Git commit/ref switching (`HEAD`, `HEAD~1`, history log), multi-page Draw.io selector with unified coordinate bounding-box alignment, cursor-anchored **Side-by-Side** pan/zoom, keyboard-accessible **Swipe** curtain, and **Onion-Skin + RGBA Pixel Diff** highlighting.
- **Code & Data-to-Diagram Generators (`Generate Class Diagram…`, `Generate Module Dependency Diagram…`, `Generate Diagram from SQL / JSON…`)**: Reverse-engineer workspace source files/folders, SQL `CREATE TABLE` DDL schemas, and JSON structures into **Mermaid**, **PlantUML**, or editable **Draw.io** class, dependency, ER, and mindmap diagrams.
- **Workspace Diagram Explorer (`drawNext.diagramExplorer`)**: Dedicated Explorer sidebar tree with empty-state welcome actions, contextual actions, debounced dual-glob discovery, and expandable Draw.io pages, PlantUML blocks, and Markdown fences.
- **On-Demand Offline Draw.io Engine Pack (`drawNext.drawio.offlineMode`)**: Keep the default VSIX lightweight while allowing streaming download (with live MB/% progress) or `.war`/`.zip` import of the Draw.io webapp into `globalStorageUri`, served via an ephemeral `127.0.0.1` loopback server for 100% air-gapped editing.
- **Multi-Page Export & Zero-Dependency PDF 1.4 Export**: Export Draw.io, Mermaid, and PlantUML diagrams (including 1/2/4/8-bit PLTE indexed, grayscale, and RGBA PNGs) directly to `.pdf` (also supported in `drawNext.exportOnSave: "pdf"`), and batch-export multi-page Draw.io `<diagram>` tabs even when unopened.
- **Expanded Diagram Conversions**: Structured `classDiagram`, `erDiagram`, and `mindmap` layout engines in Mermaid-to-Draw.io conversion, plus bidirectional **PlantUML ↔ Mermaid** converters (`DrawNext: Convert PlantUML to Mermaid` / `Convert Mermaid to PlantUML`).
- **Markdown Diagram Workflows & Offscreen Mermaid Export**: Enriched Markdown fence CodeLens (`Export as SVG`, `Export as PNG`, `Open in Draw.io`, `Extract to .drawio.svg`), local `baseDir` + HTTP `POST` fallback for large Markdown PlantUML fences, and serialized background Mermaid worker rendering.
- **Presentation & Spotlight Mode + Compact Single-Row Toolbar**: Compact `Export ▾` popover menu for narrow split panes, plus distraction-free presentation view (`p` / `Present`) with multi-diagram spotlight highlighting and **Laser Pointer**.
- **Deep Language Intelligence & Instant Static Linter**: Added `DocumentLinkProvider`, `HoverProvider` (C4 macro docs & inline diagram thumbnails), `RenameProvider` (`F2` block-scoped rename), `DocumentColorProvider`, `CodeActionProvider` (`Quick Fix`), PlantUML Stdlib completions, C4 `SignatureHelpProvider`, and zero-subprocess static syntax diagnostics when the preview panel is closed.
- **Architecture, Performance & Security Hardening**: FIFO local PlantUML pipe queue eliminating multi-block Markdown self-cancellation, prefix/suffix minimal range `WorkspaceEdit` on Draw.io saves, `flushPendingEdits()` synchronization, shared protocol discriminated unions, unified host-injected Settings Drawer i18n dictionary, untrusted-workspace CSP/code-link boundary guards, and zero-`innerHTML` Settings Drawer DOM rendering.

## 0.2.0

- Slide-in Settings Drawer (`DrawNext: Open DrawNext Settings Drawer`, `⚙` toolbar button in Draw.io and Diagram Preview) with one-click `中 | EN` display language toggle (`drawNext.language`: `Auto` / `Simplified Chinese` / `English`) that switches DrawNext UI, CodeLens, preview toolbars, and the embedded Draw.io editor language live without restarting VS Code.
- Hide the bottom-right GitHub badge/icon inside the embedded Draw.io editor by default (`drawNext.drawio.hideGithubIcon`).
- Diagram preview minimap (`m` or `Map` toolbar button) with viewport indicator and click/drag panning, plus in-diagram text search & highlight (`Cmd/Ctrl+F` or `/`).
- Code Links across Draw.io and Diagram Previews: jump from `#SymbolName` or `path/to/file.ts:line` diagram labels directly to workspace definitions (`DrawNext: Navigate Draw.io Code Links…`, status bar `Code Links` button, or `Cmd/Ctrl+Click` in preview), and insert workspace symbols onto the Draw.io canvas (`DrawNext: Insert Workspace Code Symbol into Draw.io…`).
- Context-aware IntelliSense (`CompletionItemProvider` for keywords, `!theme` names, `skinparam` properties, directives, and declared node/participant IDs) and document formatting (`Shift+Alt+F`) for Mermaid and PlantUML.
- Interactive hover zoom/pan toolbar (`−` / `100%` / `+` and `Ctrl/Cmd/Alt+Wheel`) on rendered Mermaid and PlantUML diagrams inside VS Code's built-in Markdown preview.
- PlantUML ecosystem workflows: `Alt+D` preview shortcut, HTTP `POST` fallback for large server diagrams, `DrawNext: Generate Shareable PlantUML URL…`, `DrawNext: Export All Diagrams in Document…` (multi-block `.puml` and `.md`), and `DrawNext: Extract Embedded Diagram Source` (recovers embedded `<mxfile>` XML or PlantUML `<!--SRC=[...]-->` source from `.svg`/`.png` files).
- Support `*.dio.svg`, `*.dio.png`, and `*.dio.xml` file extensions in the Draw.io custom editor.
- Extension logo (`icon.png`) and colorful top-right toolbar quick-menu icon (`DrawNext: Diagram Menu`, `drawNext.toolbar.showQuickMenu`), plus direct top-right toolbar icons for diagram export, PNG copy, and Mermaid-to-Draw.io conversion.
- Edit `*.drawio.svg` and `*.drawio.png` files directly in the draw.io editor: edits rewrite valid SVG/PNG images with the diagram embedded inside.
- Markdown support for PlantUML: syntax highlighting and built-in Markdown preview rendering for ```` ```plantuml ```` / ```` ```puml ```` blocks (`drawNext.markdown.plantuml`).
- Copy diagrams as PNG images directly to the clipboard from both the Mermaid/PlantUML preview toolbar and the draw.io editor (`DrawNext: Copy Draw.io Diagram as PNG` / `SVG`), with configurable scale (`drawNext.preview.pngScale`) and transparent background (`drawNext.preview.pngTransparent`).
- Convert Mermaid diagrams into editable draw.io diagrams (`DrawNext: Open Mermaid Diagram in Draw.io…`), available from the editor title bar, Explorer context menu, and CodeLens.
- Language intelligence for Mermaid and PlantUML: inline editor error diagnostics (Problems panel), Outline / Breadcrumbs symbols, CodeLens actions (`drawNext.editor.codeLens`), code snippets, and `DrawNext: New Diagram from Template…`.
- Preview enhancements: dynamic active-editor following with Pin/Lock toggle (`drawNext.preview.followActiveEditor`), background switcher (`Auto` / `Light` / `Dark` / `Grid`), double-click on preview elements to jump to the matching source line, and `◀` / `▶` (`[` / `]`) navigation across multi-diagram `.puml` files and `newpage` pages.
- Auto-export sidecar `.svg` or `.png` images on save (`drawNext.exportOnSave`, `drawNext.exportOnSaveOutDir`).
- Mount custom workspace `<mxlibrary>` shape libraries in draw.io (`drawNext.drawio.customLibraries`).
- VS Code shortcuts (command palette, quick open, close editor, Ctrl+Tab, editor groups, …) work while the draw.io editor has focus; `drawNext.drawio.vscodeShortcuts` turns this off.
- `drawNext.drawio.svgColorScheme` setting: keep draw.io's adaptive SVG colors (`auto`) or pin them to `light` / `dark`.
- Local PlantUML rendering reuses a persistent background process and caches rendered SVGs for faster updates and instant block switching.
- Lazy-load Mermaid in the built-in Markdown preview only when a document contains a `mermaid` block, respecting `drawNext.mermaid.theme` and live theme changes.
- Workspace Trust support: restrict executable paths and external rendering endpoints in untrusted workspaces.
- Fix: empty `.drawio` files no longer hang while loading.
- Fix: Mermaid blocks render reliably in the built-in Markdown preview.
- Fix: draw.io no longer gets stuck on "Loading draw.io…" when opened from the browser cache.
- Fix: PlantUML diagrams with nested `@startsub`/`@endsub`, block-commented markers, or nested `<svg>` sprites render without truncation.

## 0.1.0

- draw.io custom editor (embed mode) with autosave sync, Cmd/Ctrl+S save, external-change reload and editable SVG/PNG export.
- Live Mermaid preview (bundled Mermaid, works offline) with zoom/pan and SVG/PNG export.
- Live PlantUML preview via PlantUML server or local `plantuml.jar`; picks the diagram under the cursor.
- Mermaid rendering in the built-in Markdown preview.
- Syntax highlighting for Mermaid and PlantUML; Mermaid highlighting inside Markdown code blocks.
- English and Simplified Chinese UI.
