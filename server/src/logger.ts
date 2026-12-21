import type { ErrorCode } from '@promptforge/shared';

// The logger only accepts these fixed shapes, so request/response bodies, headers,
// prompts, responses and keys cannot reach it by accident.
export interface RequestLogEntry {
  method: string;
  route: string; // route-table id, or 'unmatched'
  status: number;
  durationMs: number;
  code?: ErrorCode;
}

export interface Logger {
  request(entry: RequestLogEntry): void;
  event(name: string): void; // fixed, developer-authored strings only
}

export function createLogger(write: (line: string) => void = (l) => console.log(l)): Logger {
  return {
    request(e) {
      const code = e.code ? ` code=${e.code}` : '';
      write(`[server] ${e.method} ${e.route} ${e.status} ${Math.round(e.durationMs)}ms${code}`);
    },
    event(name) {
      write(`[server] ${name}`);
    },
  };
}

export const silentLogger: Logger = { request() {}, event() {} };
