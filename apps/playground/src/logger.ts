export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export interface LogEntry {
  readonly ts: string;
  readonly level: Exclude<LogLevel, 'silent'>;
  readonly scope: string;
  readonly message: string;
  readonly data?: unknown;
}

const LEVEL_RANK: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const MAX_HISTORY = 300;
const STORAGE_KEY = 'tartlet-log-level';
const REDACT_KEY_RE = /(?:token|secret|password|passwd|apikey|api_key|authorization|bearer|credential|cookie)/i;

const history: LogEntry[] = [];
const listeners = new Set<(entry: LogEntry) => void>();

export function isLogLevel(value: string): value is LogLevel {
  return value === 'debug' || value === 'info' || value === 'warn' || value === 'error' || value === 'silent';
}

function detectInitialLevel(): LogLevel {
  try {
    const search = globalThis.location.search;
    const params = new URLSearchParams(search);
    const qLevel = params.get('log') ?? (params.has('debug') ? 'debug' : null);
    if (qLevel !== null && isLogLevel(qLevel)) return qLevel;
  } catch {
    // Ignore URL parsing errors in non-standard environments.
  }
  try {
    const saved = globalThis.localStorage.getItem(STORAGE_KEY);
    if (saved !== null && isLogLevel(saved)) return saved;
  } catch {
    // Ignore storage access errors (e.g. restricted or worker contexts).
  }
  if (import.meta.env.DEV) return 'debug';
  return 'info';
}

let currentLevel: LogLevel = detectInitialLevel();

export function getLogLevel(): LogLevel {
  return currentLevel;
}

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, level);
  } catch {
    // Ignore storage access errors.
  }
}

export function onLogEntry(listener: (entry: LogEntry) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLogHistory(): readonly LogEntry[] {
  return history;
}

export function clearLogHistory(): void {
  history.length = 0;
}

export function summarizeValue(val: unknown, depth = 0): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'boolean' || typeof val === 'number') return val;
  if (typeof val === 'bigint') return `${val.toString()}n`;
  if (typeof val === 'string') {
    return val.length > 160 ? `${val.slice(0, 120)}… (${String(val.length)} chars)` : val;
  }
  if (val instanceof Uint8Array) {
    return `Uint8Array(${String(val.byteLength)} bytes)`;
  }
  if (val instanceof ArrayBuffer) {
    return `ArrayBuffer(${String(val.byteLength)} bytes)`;
  }
  if (val instanceof Error) {
    return {
      name: val.name,
      message: val.message,
      ...(val.stack !== undefined ? { stack: val.stack } : {}),
    };
  }
  if (typeof val === 'object') {
    if (depth >= 2) {
      return Array.isArray(val) ? `Array(${String(val.length)})` : '[Object]';
    }
    if (Array.isArray(val)) {
      if (val.length > 8) {
        return [...val.slice(0, 6).map((v) => summarizeValue(v, depth + 1)), `…+${String(val.length - 6)} more`];
      }
      return val.map((v) => summarizeValue(v, depth + 1));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = REDACT_KEY_RE.test(k) ? '[REDACTED]' : summarizeValue(v, depth + 1);
    }
    return out;
  }
  if (typeof val === 'symbol') return val.toString();
  if (typeof val === 'function') return `[Function ${val.name || 'anonymous'}]`;
  return '[Unknown]';
}

export function formatError(err: unknown): {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
} {
  if (err instanceof Error) {
    return {
      name: err.name || 'Error',
      message: err.message || err.name || 'Error',
      ...(err.stack !== undefined ? { stack: err.stack } : {}),
    };
  }
  return {
    name: 'Error',
    message: typeof err === 'string' ? err : JSON.stringify(summarizeValue(err)),
  };
}

function emit(level: Exclude<LogLevel, 'silent'>, scope: string, message: string, data?: unknown): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    ...(data !== undefined ? { data: summarizeValue(data) } : {}),
  };

  history.push(entry);
  if (history.length > MAX_HISTORY) {
    history.splice(0, history.length - MAX_HISTORY);
  }

  for (const listener of listeners) {
    try {
      listener(entry);
    } catch {
      // Never let a log listener break execution.
    }
  }

  if (LEVEL_RANK[level] < LEVEL_RANK[currentLevel]) return;

  const prefix = `[tartlet:${scope}]`;
  const fn =
    level === 'error'
      ? console.error
      : level === 'warn'
        ? console.warn
        : level === 'info'
          ? console.info
          : console.debug;

  if (entry.data !== undefined) {
    fn(prefix, message, entry.data);
  } else {
    fn(prefix, message);
  }
}

export interface Logger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export function createLogger(scope: string): Logger {
  return {
    debug: (message, data) => {
      emit('debug', scope, message, data);
    },
    info: (message, data) => {
      emit('info', scope, message, data);
    },
    warn: (message, data) => {
      emit('warn', scope, message, data);
    },
    error: (message, data) => {
      emit('error', scope, message, data);
    },
  };
}

export function buildDiagnosticsReport(context: Record<string, unknown> = {}): string {
  const standalone =
    typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(display-mode: standalone)').matches;
  const report = {
    app: 'tartlet-playground',
    generatedAt: new Date().toISOString(),
    url: `${globalThis.location.origin}${globalThis.location.pathname}`,
    userAgent: globalThis.navigator.userAgent,
    online: globalThis.navigator.onLine,
    pwaStandalone: standalone,
    logLevel: currentLevel,
    context: summarizeValue(context),
    recentLogs: history.slice(-100),
  };
  return JSON.stringify(report, null, 2);
}

export function installGlobalErrorHandlers(scope = 'global'): () => void {
  const log = createLogger(scope);
  const onError = (event: ErrorEvent): void => {
    log.error('Uncaught error', {
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      error: event.error !== undefined ? formatError(event.error) : undefined,
    });
  };
  const onRejection = (event: PromiseRejectionEvent): void => {
    log.error('Unhandled promise rejection', formatError(event.reason));
  };
  globalThis.addEventListener('error', onError);
  globalThis.addEventListener('unhandledrejection', onRejection);
  return () => {
    globalThis.removeEventListener('error', onError);
    globalThis.removeEventListener('unhandledrejection', onRejection);
  };
}
