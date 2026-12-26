// Minimal RFC 6455 WebSocket server built on Node's http/crypto only (no dependencies).
// Supports the message sizes and features needed by FRONTIER's JSON protocol:
// text frames, fragmented large frames from clients, ping/pong and close.

import type { Server as HttpServer } from 'node:http';
import { createHash } from 'node:crypto';

export interface WsConnection {
  id: number;
  send(text: string): void;
  close(code?: number, reason?: string): void;
  onMessage?: (text: string) => void;
  onClose?: () => void;
}

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;
let nextConnectionId = 1;

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

interface ParsedFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
  consumed: number;
}

function parseFrame(buffer: Buffer): ParsedFrame | null {
  if (buffer.length < 2) return null;
  const b0 = buffer[0];
  const b1 = buffer[1];
  const fin = (b0 & 0x80) !== 0;
  const opcode = b0 & 0x0f;
  const masked = (b1 & 0x80) !== 0;
  let length = b1 & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    const big = buffer.readBigUInt64BE(2);
    if (big > BigInt(MAX_MESSAGE_BYTES)) return { fin, opcode: 0x8, payload: Buffer.alloc(0), consumed: buffer.length };
    length = Number(big);
    offset = 10;
  }
  if (length > MAX_MESSAGE_BYTES) return { fin, opcode: 0x8, payload: Buffer.alloc(0), consumed: buffer.length };
  let maskKey: Buffer | null = null;
  if (masked) {
    if (buffer.length < offset + 4) return null;
    maskKey = buffer.subarray(offset, offset + 4);
    offset += 4;
  }
  if (buffer.length < offset + length) return null;
  const payload = Buffer.from(buffer.subarray(offset, offset + length));
  if (maskKey) {
    for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
  }
  return { fin, opcode, payload, consumed: offset + length };
}

export function attachWebSocketServer(server: HttpServer, onConnection: (conn: WsConnection) => void, path = '/ws'): void {
  server.on('upgrade', (req, socket) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== path && url.pathname !== '/') {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const key = req.headers['sec-websocket-key'];
      if (typeof key !== 'string' || !key) {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const accept = createHash('sha1').update(`${key}${GUID}`).digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
      );
      socket.setNoDelay?.(true);
      let buffer = Buffer.alloc(0);
      let closed = false;
      let finished = false;
      let fragmented: Buffer[] = [];
      let fragmentedOpcode = 0;

      const conn: WsConnection = {
        id: nextConnectionId++,
        send(text: string) {
          if (closed) return;
          try {
            socket.write(encodeFrame(0x1, Buffer.from(text, 'utf8')));
          } catch {
            // Socket already gone; close handler cleans up.
          }
        },
        close(code = 1000, reason = '') {
          if (closed) return;
          closed = true;
          try {
            const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
            payload.writeUInt16BE(code, 0);
            payload.write(reason, 2);
            socket.write(encodeFrame(0x8, payload));
          } catch {
            // ignore
          }
          try {
            socket.end();
          } catch {
            // ignore
          }
        },
      };

      const finish = (): void => {
        if (finished) return;
        finished = true;
        closed = true;
        try {
          socket.destroy();
        } catch {
          // ignore
        }
        conn.onClose?.();
      };

      socket.on('close', finish);
      socket.on('error', finish);
      socket.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (!closed) {
          const frame = parseFrame(buffer);
          if (!frame) break;
          buffer = buffer.subarray(frame.consumed);
          if (frame.opcode === 0x8) {
            conn.close(1000, '');
            return;
          }
          if (frame.opcode === 0x9) {
            try {
              socket.write(encodeFrame(0xa, frame.payload));
            } catch {
              // ignore
            }
            continue;
          }
          if (frame.opcode === 0xa) continue;
          if (frame.opcode === 0x1 || frame.opcode === 0x0) {
            if (frame.opcode === 0x1) {
              fragmented = [frame.payload];
              fragmentedOpcode = 0x1;
            } else {
              fragmented.push(frame.payload);
            }
            if (!frame.fin) continue;
            const payload = fragmented.length === 1 ? fragmented[0] : Buffer.concat(fragmented);
            fragmented = [];
            if (fragmentedOpcode === 0x1) {
              try {
                conn.onMessage?.(payload.toString('utf8'));
              } catch (err) {
                console.error('[ws] message handler error:', err);
              }
            }
          }
        }
      });

      onConnection(conn);
    } catch (err) {
      console.error('[ws] upgrade error:', err);
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    }
  });
}
