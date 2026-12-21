import { vi } from 'vitest';

/**
 * Replaces the browser network entry points we can intercept in jsdom (fetch,
 * XMLHttpRequest, WebSocket, navigator.sendBeacon) with recorders.
 *
 * Limits: this only detects calls to those four APIs made from script. It does not prove the
 * absence of all network traffic (e.g. resource loads via <img>/<link>, EventSource, or
 * anything outside the jsdom environment). It is a regression guard, not a proof.
 */
export function installNetworkGuard() {
  const calls: string[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      calls.push('fetch');
      return Promise.reject(new Error('network blocked by test guard'));
    }),
  );
  const xhrOpen = vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(() => {
    calls.push('XMLHttpRequest.open');
  });
  const xhrSend = vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => {
    calls.push('XMLHttpRequest.send');
  });
  vi.stubGlobal(
    'WebSocket',
    function BlockedWebSocket() {
      calls.push('WebSocket');
      throw new Error('network blocked by test guard');
    },
  );

  // jsdom does not implement sendBeacon, so define a recorder and remove it afterwards.
  const hadBeacon = 'sendBeacon' in navigator;
  const originalBeacon = (navigator as Navigator & { sendBeacon?: unknown }).sendBeacon;
  Object.defineProperty(navigator, 'sendBeacon', {
    configurable: true,
    writable: true,
    value: () => {
      calls.push('sendBeacon');
      return false;
    },
  });

  return {
    calls,
    restore() {
      vi.unstubAllGlobals();
      xhrOpen.mockRestore();
      xhrSend.mockRestore();
      if (hadBeacon) {
        Object.defineProperty(navigator, 'sendBeacon', {
          configurable: true,
          writable: true,
          value: originalBeacon,
        });
      } else {
        Reflect.deleteProperty(navigator, 'sendBeacon');
      }
    },
  };
}
