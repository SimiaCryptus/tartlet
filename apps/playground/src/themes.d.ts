export interface ThemeSwatches {
  readonly canvas?: string;
  readonly surface?: string;
  readonly text?: string;
  readonly brand?: string;
  readonly accent?: string;
}

export interface ThemeDescriptor {
  readonly id: string;
  readonly label: string;
  readonly colorScheme: 'light' | 'dark';
  readonly isDefault: boolean;
  readonly attribute: string;
  readonly className: string;
  readonly swatches: ThemeSwatches;
  readonly tokens: Readonly<Record<string, string>>;
}

export declare const project: string;
export declare const defaultTheme: string;
export declare const prefix: string;
export declare const scope: string;
export declare const switchMode: readonly string[];
export declare const css: string;
export declare const themes: readonly ThemeDescriptor[];
export declare const themeIds: readonly string[];
export declare function getTheme(id: string): ThemeDescriptor | null;
export declare function applyTheme(id: string | null | undefined, root?: HTMLElement | null): ThemeDescriptor | null;

declare const manifest: {
  readonly project: string;
  readonly defaultTheme: string;
  readonly prefix: string;
  readonly scope: string;
  readonly switchMode: readonly string[];
  readonly css: string;
  readonly themes: readonly ThemeDescriptor[];
  readonly themeIds: readonly string[];
  readonly getTheme: typeof getTheme;
  readonly applyTheme: typeof applyTheme;
};
export default manifest;
