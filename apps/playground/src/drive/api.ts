// Minimal Google Drive v3 REST client (fetch only, no gapi Drive client).
import { accessToken, clearToken } from './auth';

const API = 'https://www.googleapis.com/drive/v3/files';
const UP = 'https://www.googleapis.com/upload/drive/v3/files';
const FIELDS = 'id,name,mimeType,headRevisionId,capabilities(canEdit)';

export interface DriveFileMeta {
  readonly id: string;
  readonly name: string;
  readonly mimeType?: string;
  readonly headRevisionId?: string;
  readonly capabilities?: {
    readonly canEdit?: boolean;
  };
}

export class AuthError extends Error {
  readonly auth = true;
  constructor(msg = 'Google Drive sign-in needed.') {
    super(msg);
    this.name = 'AuthError';
  }
}

export function isAuthError(e: unknown): e is AuthError {
  return e instanceof AuthError || (typeof e === 'object' && e !== null && (e as { auth?: unknown }).auth === true);
}

async function call(url: string, opts: RequestInit = {}): Promise<Response> {
  const t = accessToken();
  if (!t) throw new AuthError();
  const headers = new Headers(opts.headers);
  headers.set('authorization', `Bearer ${t}`);
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401) {
    clearToken();
    throw new AuthError('Your Google Drive session expired.');
  }
  if (!res.ok) {
    let msg = '';
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      msg = body.error?.message ?? '';
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(`Google Drive error ${String(res.status)}${msg ? `: ${msg}` : ''}`);
  }
  return res;
}

const q = (): string => `fields=${encodeURIComponent(FIELDS)}&supportsAllDrives=true`;
const fid = (id: string): string => encodeURIComponent(id);

export const getMeta = (id: string): Promise<DriveFileMeta> =>
  call(`${API}/${fid(id)}?${q()}`).then((r) => r.json() as Promise<DriveFileMeta>);

export const download = (id: string): Promise<string> =>
  call(`${API}/${fid(id)}?alt=media&supportsAllDrives=true`).then((r) => r.text());

function multipart(
  meta: Record<string, unknown>,
  text: string,
  type: string,
): { headers: Record<string, string>; body: string } {
  let b: string;
  do {
    b = `tartlet-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  } while (text.includes(b));
  const body = [
    `--${b}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(meta),
    `--${b}`,
    `Content-Type: ${type}; charset=UTF-8`,
    '',
    text,
    `--${b}--`,
    '',
  ].join('\r\n');
  return { headers: { 'content-type': `multipart/related; boundary=${b}` }, body };
}

export interface CreateFileOptions {
  readonly name: string;
  readonly parents?: readonly string[];
  readonly mimeType: string;
  readonly text: string;
}

export function createFile({ name, parents, mimeType, text }: CreateFileOptions): Promise<DriveFileMeta> {
  const meta: Record<string, unknown> = {
    name,
    mimeType,
    ...(parents && parents.length > 0 ? { parents } : {}),
  };
  return call(`${UP}?uploadType=multipart&${q()}`, {
    method: 'POST',
    ...multipart(meta, text, mimeType),
  }).then((r) => r.json() as Promise<DriveFileMeta>);
}

export function updateFile(id: string, text: string, mimeType: string): Promise<DriveFileMeta> {
  return call(`${UP}/${fid(id)}?uploadType=media&${q()}`, {
    method: 'PATCH',
    headers: { 'content-type': `${mimeType}; charset=UTF-8` },
    body: text,
  }).then((r) => r.json() as Promise<DriveFileMeta>);
}
