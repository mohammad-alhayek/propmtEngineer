import { DEFAULT_CLIENT_PORT, DEFAULT_SERVER_PORT, LOOPBACK_HOST } from '@promptforge/shared';
import { describe, expect, it } from 'vitest';
import config from '../../vite.config';

describe('dev server configuration', () => {
  it('derives host and ports from the shared constants', () => {
    expect(config.server?.host).toBe(LOOPBACK_HOST);
    expect(config.server?.port).toBe(DEFAULT_CLIENT_PORT);
    expect(config.server?.strictPort).toBe(true);
  });

  it('proxies /api to the same host and port the server listens on', () => {
    const proxy = config.server?.proxy as Record<string, string> | undefined;
    expect(proxy?.['/api']).toBe(`http://${LOOPBACK_HOST}:${DEFAULT_SERVER_PORT}`);
  });

  it('keeps the shared ports distinct and on loopback', () => {
    expect(DEFAULT_SERVER_PORT).not.toBe(DEFAULT_CLIENT_PORT);
    expect(LOOPBACK_HOST).toBe('127.0.0.1');
  });
});
