/**
 * Listening for this machine only.
 *
 * Flamingo's servers have no login: whoever can connect can read and change
 * the board. So they bind the loopback addresses (127.0.0.1 and ::1) instead
 * of every interface, and nothing else on the Wi-Fi or LAN can connect.
 *
 * Three platform facts shape the code:
 *  - `*.localhost` resolves to ::1 first on macOS and to 127.0.0.1 in most
 *    other places, so both loopbacks must answer. One http.Server binds one
 *    address, so it takes 127.0.0.1 and a small net.Server on ::1 hands its
 *    sockets over (Node documents emitting 'connection' for this).
 *  - On macOS a loopback bind succeeds even when another program holds the
 *    port on every interface (the more specific address wins), which would
 *    silently take that program's local traffic. The port is therefore
 *    checked against the wildcard address first, as it always was.
 *  - macOS only lets a normal user bind a port below 1024 (the router's
 *    default, 80) on every interface. There the server falls back to the
 *    wildcard address and drops any connection that isn't from this machine.
 *    The same drop runs in every case, as a second guard.
 */

import type http from 'node:http';
import net from 'node:net';

const LOOPBACK_V4 = '127.0.0.1';
const LOOPBACK_V6 = '::1';
/** How often a port-0 listen picks a new port when ::1 turns out to be taken on the one it got. */
const EPHEMERAL_RETRIES = 5;

export interface LocalListener {
  /** The port actually bound (the one the OS picked when asked for port 0). */
  port: number;
  /**
   * True when only loopback addresses are bound. False when the port could
   * only be bound on every interface (a port below 1024 without root):
   * connections from other machines are then accepted and dropped at once,
   * rather than refused.
   */
  loopbackOnly: boolean;
  /** Stop the ::1 listener. Runs by itself when the server closes; call it first to stop both at once. */
  stop(): void;
}

/** True for 127.0.0.0/8, ::1 and IPv4 loopback as seen on a dual-stack socket (::ffff:127.x.x.x). */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  return address === LOOPBACK_V6 || address.startsWith('127.') || address.startsWith('::ffff:127.');
}

/** Destroy every connection to `server` that doesn't come from this machine. */
export function dropOutsideConnections(server: net.Server): void {
  server.on('connection', (socket: net.Socket) => {
    if (!isLoopbackAddress(socket.remoteAddress)) socket.destroy();
  });
}

function codeOf(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException).code;
}

/** `server.listen` as a promise; without `host` it binds every interface. */
function listenOnce(server: net.Server, port: number, host?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error): void => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = (): void => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    if (host === undefined) server.listen(port);
    else server.listen(port, host);
  });
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function boundPort(server: net.Server, fallback: number): number {
  const addr = server.address();
  return typeof addr === 'object' && addr !== null ? addr.port : fallback;
}

/** Rejects with EADDRINUSE when another program holds `port` on every interface. */
async function assertPortFree(port: number): Promise<void> {
  const probe = net.createServer();
  try {
    await listenOnce(probe, port);
  } catch (err) {
    if (codeOf(err) === 'EADDRINUSE') throw err;
    return; // anything else (no permission, no IPv6) is for the real bind to report
  }
  await closeServer(probe);
}

/**
 * Start `server` on `port`, reachable from this machine only. Port 0 picks a
 * free port. Rejects with the bind error (EADDRINUSE when the port is taken),
 * leaving the server not listening.
 */
export async function listenLocal(server: http.Server, port: number): Promise<LocalListener> {
  dropOutsideConnections(server);

  for (let attempt = 0; ; attempt++) {
    if (port !== 0) await assertPortFree(port);

    try {
      await listenOnce(server, port, LOOPBACK_V4);
    } catch (err) {
      if (codeOf(err) !== 'EACCES') throw err;
      // A port below 1024 without root: every interface or nothing.
      await listenOnce(server, port);
      return { port: boundPort(server, port), loopbackOnly: false, stop: () => {} };
    }
    const actual = boundPort(server, port);

    const v6 = net.createServer((socket) => server.emit('connection', socket));
    try {
      await listenOnce(v6, actual, LOOPBACK_V6);
    } catch (err) {
      const code = codeOf(err);
      if (code === 'EADDRNOTAVAIL' || code === 'EAFNOSUPPORT') {
        // This machine has no IPv6 loopback: 127.0.0.1 is all there is.
        return { port: actual, loopbackOnly: true, stop: () => {} };
      }
      await closeServer(server);
      if (code === 'EADDRINUSE' && port === 0 && attempt < EPHEMERAL_RETRIES) continue;
      throw err;
    }

    const stop = (): void => {
      if (v6.listening) v6.close();
    };
    server.once('close', stop);
    return { port: actual, loopbackOnly: true, stop };
  }
}
