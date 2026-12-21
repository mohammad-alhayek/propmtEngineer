// Network guard for the SDK-contract probes. These tests must never reach a real
// Gemini endpoint (or any other host). Three independent layers:
//   1. every probe client points at a reserved, non-resolvable host (`*.invalid`),
//   2. the global `fetch` is replaced by a function that throws,
//   3. raw socket creation and DNS lookups throw, which also covers http/https/ws.
// Any attempt that gets past the injected stub transport is recorded and fails the run.
import dns from 'node:dns';
import net from 'node:net';
import { afterAll, beforeAll, vi } from 'vitest';

export const PROBE_BASE_URL = 'https://sdk-probe.invalid';
export const blockedAttempts: string[] = [];

export function installNetworkGuard(): void {
  beforeAll(() => {
    vi.stubGlobal('fetch', (input: unknown) => {
      blockedAttempts.push(`global fetch: ${String(input)}`);
      throw new Error('NETWORK GUARD: global fetch is blocked in SDK-contract probes');
    });
    vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(() => {
      blockedAttempts.push('net.Socket.connect');
      throw new Error('NETWORK GUARD: socket connect is blocked in SDK-contract probes');
    });
    vi.spyOn(dns, 'lookup').mockImplementation(((host: string) => {
      blockedAttempts.push(`dns.lookup: ${host}`);
      throw new Error('NETWORK GUARD: DNS lookup is blocked in SDK-contract probes');
    }) as unknown as typeof dns.lookup);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}
