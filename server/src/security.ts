import type { NextFunction, Request, Response } from 'express';
import { LIMITS, DEFAULT_CLIENT_PORT, DEFAULT_SERVER_PORT, LOOPBACK_HOST } from '@promptforge/shared';
import type { ErrorCode, ProviderReason } from '@promptforge/shared';
import { fail, HTTP_STATUS } from './errors.js';
import type { Logger } from './logger.js';
import { LARGE_BODY_BYTES, isMutating, matchRoute } from './routes.js';

const LOOPBACK_NAMES = new Set([LOOPBACK_HOST, 'localhost']);

export function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

// Host header: hostname must be a loopback name (DNS-rebinding defence). The port is not
// part of the check because the Vite proxy and direct access use different ports.
export function isAllowedHost(host: string | undefined): boolean {
  if (!host) return false;
  const m = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/i.exec(host);
  return !!m && LOOPBACK_NAMES.has((m[1] ?? '').toLowerCase());
}

export function defaultAllowedOrigins(): string[] {
  return [DEFAULT_CLIENT_PORT, DEFAULT_SERVER_PORT].flatMap((p) => [
    `http://${LOOPBACK_HOST}:${p}`,
    `http://localhost:${p}`,
  ]);
}

export function sendError(res: Response, code: ErrorCode, message: string, reason?: ProviderReason): void {
  res.locals['errorCode'] = code;
  res.status(HTTP_STATUS[code]).json(fail(code, message, reason));
}

// A refused body is read and discarded before answering. Replying while the client is still writing
// lets the socket close with unread data, which resets the connection: the client then sees
// ECONNRESET instead of the 413. Draining is bounded in size and time.
const DRAIN_MAX_BYTES = 4 * 1024 * 1024;
const DRAIN_TIMEOUT_MS = 2_000;

function rejectTooLarge(req: Request, res: Response, declared: number): void {
  const reply = (): void => {
    clearTimeout(timer);
    if (!res.headersSent) sendError(res, 'PAYLOAD_TOO_LARGE', 'Request body too large.');
  };
  const timer = setTimeout(reply, DRAIN_TIMEOUT_MS);
  if (declared > DRAIN_MAX_BYTES) {
    res.setHeader('Connection', 'close');
    return reply();
  }
  req.once('end', reply);
  req.once('error', reply);
  req.resume();
}

export interface SecurityOptions {
  allowedOrigins: string[];
  logger: Logger;
}

// Runs on EVERY request, reads included. Order: request log, loopback peer, Host, route table,
// Origin, then mutating-request requirements (custom header, JSON content type).
export function securityMiddleware(opts: SecurityOptions) {
  const origins = new Set(opts.allowedOrigins);
  return (req: Request, res: Response, next: NextFunction): void => {
    const started = performance.now();
    const match = matchRoute(req.method, req.path);
    const routeId = match.kind === 'route' ? match.route.id : 'unmatched';
    res.on('finish', () => {
      const code = res.locals['errorCode'] as ErrorCode | undefined;
      opts.logger.request({
        method: req.method,
        route: routeId,
        status: res.statusCode,
        durationMs: performance.now() - started,
        ...(code ? { code } : {}),
      });
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (!isLoopbackAddress(req.socket.remoteAddress)) return sendError(res, 'FORBIDDEN', 'Loopback access only.');
    if (!isAllowedHost(req.headers.host)) return sendError(res, 'FORBIDDEN', 'Host not allowed.');
    const declared = Number(req.headers['content-length'] ?? 0);
    const maxBody = match.kind === 'route' && match.route.large ? LARGE_BODY_BYTES : LIMITS.requestBodyBytes;
    if (Number.isFinite(declared) && declared > maxBody) return rejectTooLarge(req, res, declared);
    if (match.kind === 'none') return sendError(res, 'NOT_FOUND', 'Not found.');
    if (match.kind === 'wrong-method') {
      res.setHeader('Allow', match.allow.join(', '));
      return sendError(res, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
    }
    const origin = req.headers.origin;
    if (origin !== undefined && !origins.has(origin)) return sendError(res, 'FORBIDDEN', 'Origin not allowed.');

    if (isMutating(req.method)) {
      if (req.headers['x-promptforge'] !== '1') return sendError(res, 'FORBIDDEN', 'Missing X-PromptForge header.');
      if (req.method !== 'DELETE' && !/^application\/json(\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
        return sendError(res, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
      }
    }
    res.locals['route'] = match.route;
    next();
  };
}
