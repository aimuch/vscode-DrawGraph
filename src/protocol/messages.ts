import type { SettingsSnapshot } from '../settingsSnapshot';
import type { WalkthroughStep } from '../walkthrough/walkthroughCore';

export type SettingsDrawerActionId =
  | 'downloadOfflinePack'
  | 'importOfflinePack'
  | 'removeOfflinePack'
  | 'setAiApiKey'
  | 'clearAiApiKey'
  | 'discoverAiModels'
  | 'openAiStudio';

export type PreviewRenderState = 'pending' | 'rendered' | 'error' | 'empty';

/** Discriminated union of all messages sent from the Diagram Preview webview to the Extension Host. */
export type PreviewToHostMessage =
  | { type: 'ready' }
  | {
      type: 'status';
      state: PreviewRenderState;
      width?: number;
      height?: number;
      message?: string;
      line?: number;
      /** How long the webview needed to render and show the diagram. */
      renderMs?: number;
    }
  /** Finished Mermaid markup, kept by the host because a hidden preview loses its page. */
  | { type: 'snapshot'; rev: number; svg: string }
  | { type: 'toggleLock' }
  | { type: 'navigate'; delta: number }
  | { type: 'export'; format: 'svg' | 'png' | 'pdf' | 'html'; data: string; width?: number; height?: number }
  | { type: 'autoExportData'; format: 'svg' | 'png' | 'pdf'; data: string }
  | { type: 'offscreenRendered'; requestId: number; data?: string; width?: number; height?: number; error?: string }
  | { type: 'copy'; data: string }
  | { type: 'copiedPng' }
  | { type: 'error'; message: string }
  | { type: 'openSource'; label?: string }
  | { type: 'codeLink'; target: string; fallbackLabel?: string }
  | { type: 'requestSettings' }
  | { type: 'updateSetting'; key: string; value: unknown }
  | { type: 'drawerAction'; action: SettingsDrawerActionId }
  | { type: 'openExtensionSettings' }
  | { type: 'openAiStudio' }
  | { type: 'aiFixSyntax'; errorHint?: string };

/** Discriminated union of all messages sent from the Extension Host to the Diagram Preview webview. */
export type HostToPreviewMessage =
  | {
      type: 'mermaid';
      source: string;
      theme: string;
      look?: 'classic' | 'handDrawn';
      rev: number;
      /** Refresh while typing: a syntax error is held back until typing pauses. */
      live: boolean;
      /** Earlier result for exactly this source, theme and look. */
      svg?: string;
    }
  | { type: 'svg'; svg: string; info: string; canNav: boolean }
  | {
      type: 'config';
      pngScale: number;
      pngTransparent: boolean;
      locked: boolean;
      uri: string;
      labels?: Record<string, string>;
      settings?: SettingsSnapshot;
    }
  | { type: 'silentExport'; format: 'svg' | 'png' | 'pdf' }
  | { type: 'renderOffscreen'; requestId: number; source: string; theme: string; look?: 'classic' | 'handDrawn'; format: 'svg' | 'png' }
  | { type: 'loading' }
  | { type: 'empty' }
  | { type: 'error'; message: string; live?: boolean }
  | { type: 'settingsState'; settings: SettingsSnapshot }
  | { type: 'toggleSettings'; open?: boolean; settings?: SettingsSnapshot }
  | { type: 'highlightCode'; candidates: string[] }
  | { type: 'walkthrough'; steps: WalkthroughStep[] };

/** Discriminated union of messages sent from the Draw.io bridge webview to the Extension Host. */
export type DrawioToHostMessage =
  | { type: 'ready' }
  | { type: 'phase'; phase: 'booting' | 'configured' | 'initialized' | 'ready' | 'failed' }
  | { type: 'init' }
  | { type: 'loaded' }
  | { type: 'change'; xml: string }
  | { type: 'save'; xml: string }
  | { type: 'export'; requestId: number; data?: string; error?: string }
  | { type: 'error'; message: string }
  | { type: 'requestSettings' }
  | { type: 'updateSetting'; key: string; value: unknown }
  | { type: 'drawerAction'; action: SettingsDrawerActionId }
  | { type: 'openExtensionSettings' }
  | { type: 'openAiStudio' }
  | { type: 'aiFixSyntax'; errorHint?: string };
