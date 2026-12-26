// Minimal transport abstraction so the game controller can talk to a real
// browser WebSocket in production and an in-memory transport in tests.

export interface GameTransport {
  connect(): void;
  send(text: string): void;
  close(): void;
  onOpen?: () => void;
  onMessage?: (data: string) => void;
  onClose?: (info?: { code?: number; reason?: string }) => void;
  onError?: (message: string) => void;
}

/** Browser WebSocket transport (native WebSocket, no dependencies). */
export function createWebSocketTransport(url: string): GameTransport {
  let socket: WebSocket | null = null;
  const transport: GameTransport = {
    connect() {
      if (socket) return;
      try {
        socket = new WebSocket(url);
      } catch (error) {
        transport.onError?.(error instanceof Error ? error.message : 'Could not open connection');
        return;
      }
      socket.onopen = () => transport.onOpen?.();
      socket.onmessage = (event) => {
        if (typeof event.data === 'string') transport.onMessage?.(event.data);
      };
      socket.onclose = (event) => transport.onClose?.({ code: event.code, reason: event.reason });
      socket.onerror = () => transport.onError?.('Connection error');
    },
    send(text: string) {
      if (socket && socket.readyState === WebSocket.OPEN) socket.send(text);
    },
    close() {
      try {
        socket?.close();
      } catch {
        // already closed
      }
      socket = null;
    },
  };
  return transport;
}

/** Deterministic in-memory transport pair used by tests (no network). */
export function createMemoryTransportPair(): [GameTransport, GameTransport] {
  const make = (): GameTransport => ({
    connect() {
      queueMicrotask(() => this.onOpen?.());
    },
    send() {},
    close() {},
  });
  const a = make();
  const b = make();
  a.send = (text: string) => queueMicrotask(() => b.onMessage?.(text));
  b.send = (text: string) => queueMicrotask(() => a.onMessage?.(text));
  return [a, b];
}
