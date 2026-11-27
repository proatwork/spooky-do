import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * Unit tests never open real sockets: the signed-in layout starts the live channel, and jsdom's
 * WebSocket would try to connect. This one stays CONNECTING forever; live.test.ts passes its own.
 */
class InertWebSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  readyState = 0;
  binaryType = "blob";
  send() {}
  close() {
    this.readyState = 3;
  }
}
// Assigned, not vi.stubGlobal: tests call vi.unstubAllGlobals() after each test.
globalThis.WebSocket = InertWebSocket as unknown as typeof WebSocket;

afterEach(() => {
  cleanup();
});
