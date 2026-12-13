// Google Identity Services token flow. The access token lives in memory only — never persisted.
import { CLIENT_ID, SCOPES } from './config';

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}

interface GisError {
  type?: string;
}

interface GisTokenClientConfig {
  client_id: string;
  scope: string;
  login_hint?: string;
  callback: (res: GisTokenResponse) => void;
  error_callback: (err: GisError) => void;
}

interface GisOAuth2 {
  initTokenClient(cfg: GisTokenClientConfig): { requestAccessToken(): void };
  hasGrantedAllScopes(res: GisTokenResponse, ...scopes: string[]): boolean;
  revoke(token: string, done: () => void): void;
}

interface GoogleGlobal {
  accounts?: {
    oauth2?: GisOAuth2;
  };
}

function getGoogle(): GoogleGlobal | undefined {
  return (window as unknown as { google?: GoogleGlobal }).google;
}

let token: string | null = null;
let expiry = 0;
let pending: Promise<string> | null = null;
const scripts = new Map<string, Promise<void>>();

export function loadScript(src: string): Promise<void> {
  const existing = scripts.get(src);
  if (existing) return existing;
  const p = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => {
      resolve();
    };
    s.onerror = () => {
      scripts.delete(src);
      reject(new Error(`Could not load ${new URL(src).host} (offline or blocked?)`));
    };
    document.head.append(s);
  });
  scripts.set(src, p);
  return p;
}

export const loadGis = (): Promise<void> => loadScript('https://accounts.google.com/gsi/client');

export const hasToken = (): boolean => !!token && Date.now() < expiry - 60_000;
export const accessToken = (): string | null => (hasToken() ? token : null);

export function clearToken(): void {
  token = null;
  expiry = 0;
}

// Opens Google's consent popup if needed. Call from a user gesture (click / keypress).
export async function connect(hint?: string): Promise<string> {
  if (hasToken() && token) return token;
  if (!CLIENT_ID) {
    throw new Error('This build has no Google client ID (rebuild with GOOGLE_CLIENT_ID).');
  }
  await loadGis();
  if (pending) return pending;
  const oauth = getGoogle()?.accounts?.oauth2;
  if (!oauth) throw new Error('Google Identity Services did not initialize.');
  pending = new Promise<string>((resolve, reject) => {
    const cfg: GisTokenClientConfig = {
      client_id: CLIENT_ID,
      scope: SCOPES,
      ...(hint ? { login_hint: hint } : {}),
      callback: (res) => {
        if (res.error) {
          reject(new Error(`Google sign-in: ${res.error}`));
          return;
        }
        if (!res.access_token || !oauth.hasGrantedAllScopes(res, SCOPES)) {
          reject(new Error('Google Drive access was not granted.'));
          return;
        }
        token = res.access_token;
        expiry = Date.now() + (Number(res.expires_in) || 3600) * 1000;
        resolve(token);
      },
      error_callback: (e) => {
        reject(
          new Error(
            e.type === 'popup_closed'
              ? 'The Google sign-in window was closed.'
              : e.type === 'popup_failed_to_open'
                ? 'The Google sign-in popup was blocked.'
                : `Google sign-in failed${e.type ? `: ${e.type}` : '.'}`,
          ),
        );
      },
    };
    const client = oauth.initTokenClient(cfg);
    client.requestAccessToken();
  }).finally(() => {
    pending = null;
  });
  return pending;
}

export function signOut(): void {
  if (token) {
    getGoogle()?.accounts?.oauth2?.revoke(token, () => {
      // revoked
    });
  }
  clearToken();
}
