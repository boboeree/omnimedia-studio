/**
 * OmniMedia Studio (声浪工坊) — Typed Isomorphic Web <-> Electron Runtime Bridge & Text Utilities
 */

export interface JianyingInstallInput {
  zipUrl?: string;
  zipPath?: string;
  projectTitle?: string;
}

export interface RuntimeBridgeResult {
  mode?: 'electron' | 'web' | string;
  ok?: boolean;
  downloaded?: boolean;
  fallback?: boolean;
  installedPath?: string;
  platform?: string;
  [key: string]: unknown;
}

export interface RuntimeInfoPayload {
  mode: 'electron' | 'web' | string;
  userAgent?: string;
  platform?: string;
  jianyingDraftDir?: string;
  [key: string]: unknown;
}

export interface OmniRuntimeSDK {
  isElectron?: () => boolean;
  getInfo?: () => Promise<RuntimeInfoPayload>;
  installJianyingDraft?: (input: JianyingInstallInput) => Promise<RuntimeBridgeResult>;
  revealFile?: (filePathOrUrl: string) => Promise<RuntimeBridgeResult>;
  openCreatorLogin?: (platform: string) => Promise<RuntimeBridgeResult>;
  readClipboardUrl?: () => Promise<string>;
}

export interface ElectronBridgeAPI {
  isElectron?: boolean;
  installJianyingDraft?: (input: JianyingInstallInput) => Promise<RuntimeBridgeResult>;
  revealInFolder?: (filePathOrUrl: string) => Promise<RuntimeBridgeResult>;
  openCreatorLogin?: (platform: string) => Promise<RuntimeBridgeResult>;
  readClipboardText?: () => Promise<string>;
}

declare global {
  interface Window {
    OmniRuntime?: OmniRuntimeSDK;
    electronAPI?: ElectronBridgeAPI;
  }
}

const EMOJI_RE = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\u200D)+/gu;

/**
 * Strips OS emojis from UI chrome strings while preserving CJK, ASCII, numbers, and punctuation.
 */
export function stripEmojis(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(EMOJI_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function safeUrl(url: unknown): string {
  const s = String(url ?? '').trim();
  if (!s) return '#';
  if (s.startsWith('/') || s.startsWith('./')) return s;
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8000';
    const parsed = new URL(s, base);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '#';
  }
  return '#';
}

export function isElectronRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const sdk = window.OmniRuntime;
  const eApi = window.electronAPI;
  return Boolean(
    eApi?.isElectron || (sdk && typeof sdk.isElectron === 'function' && sdk.isElectron()),
  );
}

export function getRuntime() {
  const sdk = typeof window !== 'undefined' ? window.OmniRuntime : undefined;
  const eApi = typeof window !== 'undefined' ? window.electronAPI : undefined;

  return {
    isElectron: isElectronRuntime,
    getMode: (): 'electron' | 'web' => (isElectronRuntime() ? 'electron' : 'web'),
    getInfo: async (): Promise<RuntimeInfoPayload> => {
      if (sdk && typeof sdk.getInfo === 'function') {
        try {
          return await sdk.getInfo();
        } catch {
          // fall through
        }
      }
      return {
        mode: isElectronRuntime() ? 'electron' : 'web',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      };
    },
    installJianyingDraft: async ({
      zipUrl = '',
      zipPath = '',
      projectTitle = 'OmniMedia_Draft',
    }: JianyingInstallInput = {}): Promise<RuntimeBridgeResult> => {
      if (sdk && typeof sdk.installJianyingDraft === 'function') {
        return sdk.installJianyingDraft({ zipUrl, zipPath, projectTitle });
      }
      if (isElectronRuntime() && eApi && typeof eApi.installJianyingDraft === 'function') {
        return eApi.installJianyingDraft({ zipUrl, zipPath, projectTitle });
      }
      if (zipUrl && typeof document !== 'undefined') {
        const a = document.createElement('a');
        a.href = safeUrl(zipUrl);
        a.download = `${projectTitle}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      return { mode: 'web', downloaded: Boolean(zipUrl), fallback: true };
    },
    revealFile: async (filePathOrUrl: string): Promise<RuntimeBridgeResult> => {
      if (sdk && typeof sdk.revealFile === 'function') {
        return sdk.revealFile(filePathOrUrl);
      }
      if (isElectronRuntime() && eApi && typeof eApi.revealInFolder === 'function') {
        return eApi.revealInFolder(filePathOrUrl);
      }
      if (filePathOrUrl && typeof window !== 'undefined') {
        window.open(safeUrl(filePathOrUrl), '_blank', 'noopener');
      }
      return { mode: 'web', fallback: true };
    },
    openCreatorLogin: async (platform: string): Promise<RuntimeBridgeResult> => {
      if (sdk && typeof sdk.openCreatorLogin === 'function') {
        return sdk.openCreatorLogin(platform);
      }
      if (isElectronRuntime() && eApi && typeof eApi.openCreatorLogin === 'function') {
        return eApi.openCreatorLogin(platform);
      }
      return { mode: 'web', fallback: true, platform };
    },
    readClipboardUrl: async (): Promise<string> => {
      if (sdk && typeof sdk.readClipboardUrl === 'function') {
        return sdk.readClipboardUrl();
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        return navigator.clipboard.readText();
      }
      return '';
    },
  };
}
