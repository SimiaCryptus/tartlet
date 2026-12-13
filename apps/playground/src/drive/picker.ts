// Google Picker: choose a Tartlet sketch or album in Drive. Picking grants drive.file access to that file.
import { ALBUM_MIME, API_KEY, APP_ID, SKETCH_MIME } from './config';
import { connect, loadScript } from './auth';

interface PickerDocsView {
  setMimeTypes(types: string): PickerDocsView;
  setMode(mode: string): PickerDocsView;
  setIncludeFolders(include: boolean): PickerDocsView;
  setEnableDrives(enable: boolean): PickerDocsView;
}

interface PickerBuilder {
  setAppId(appId: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setOrigin(origin: string): PickerBuilder;
  setTitle(title: string): PickerBuilder;
  addView(view: PickerDocsView): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setCallback(cb: (data: Record<string, unknown>) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void };
}

interface GooglePickerNamespace {
  ViewId: { DOCS: string };
  DocsViewMode: { LIST: string };
  Feature: { SUPPORT_DRIVES: string };
  Response: { ACTION: string; DOCUMENTS: string };
  Action: { PICKED: string; CANCEL: string };
  Document: { ID: string };
  DocsView: new (viewId: string) => PickerDocsView;
  PickerBuilder: new () => PickerBuilder;
}

interface GapiGlobal {
  load?: (
    name: string,
    opts: {
      callback: () => void;
      onerror: () => void;
      timeout: number;
      ontimeout: () => void;
    },
  ) => void;
}

function getGapi(): GapiGlobal | undefined {
  return (window as unknown as { gapi?: GapiGlobal }).gapi;
}

function getPicker(): GooglePickerNamespace | undefined {
  return (window as unknown as { google?: { picker?: GooglePickerNamespace } }).google?.picker;
}

export const pickerConfigured = (): boolean => !!(API_KEY && APP_ID);

export const preloadPicker = (): Promise<void> | null =>
  pickerConfigured()
    ? loadScript('https://apis.google.com/js/api.js').catch(() => {
        // preload is best-effort
      })
    : null;

export interface PickFileOptions {
  readonly title?: string;
  readonly mimeTypes?: readonly string[];
}

const DEFAULT_TYPES = [SKETCH_MIME, ALBUM_MIME, 'text/plain', 'application/json', 'application/octet-stream'];

export async function pickFile(opts: PickFileOptions = {}): Promise<string | null> {
  if (!pickerConfigured()) {
    throw new Error(
      'This build has no Picker configuration (rebuild with GOOGLE_API_KEY and GOOGLE_APP_ID). You can still use Drive’s “Open with ▸ Tartlet”.',
    );
  }
  const token = await connect(); // first: keeps the popup inside the user gesture
  await loadScript('https://apis.google.com/js/api.js');
  const gapi = getGapi();
  if (!gapi?.load) throw new Error('Google Picker API did not initialize.');
  await new Promise<void>((resolve, reject) => {
    gapi.load?.('picker', {
      callback: resolve,
      onerror: () => {
        reject(new Error('Could not load Google Picker.'));
      },
      timeout: 15_000,
      ontimeout: () => {
        reject(new Error('Timed out loading Google Picker.'));
      },
    });
  });
  const P = getPicker();
  if (!P) throw new Error('Google Picker did not initialize.');
  return new Promise<string | null>((resolve) => {
    const types = (opts.mimeTypes ?? DEFAULT_TYPES).join(',');
    const mine = new P.DocsView(P.ViewId.DOCS).setMimeTypes(types).setMode(P.DocsViewMode.LIST).setIncludeFolders(true);
    const shared = new P.DocsView(P.ViewId.DOCS)
      .setMimeTypes(types)
      .setMode(P.DocsViewMode.LIST)
      .setIncludeFolders(true)
      .setEnableDrives(true);
    new P.PickerBuilder()
      .setAppId(APP_ID)
      .setOAuthToken(token)
      .setDeveloperKey(API_KEY)
      .setOrigin(location.origin)
      .setTitle(opts.title ?? 'Open a Tartlet sketch or album')
      .addView(mine)
      .addView(shared)
      .enableFeature(P.Feature.SUPPORT_DRIVES)
      .setCallback((d) => {
        const a = d[P.Response.ACTION];
        if (a === P.Action.PICKED) {
          const docs = d[P.Response.DOCUMENTS] as readonly Record<string, unknown>[] | undefined;
          const id = docs?.[0]?.[P.Document.ID];
          resolve(typeof id === 'string' ? id : null);
        } else if (a === P.Action.CANCEL) {
          resolve(null);
        }
      })
      .build()
      .setVisible(true);
  });
}
