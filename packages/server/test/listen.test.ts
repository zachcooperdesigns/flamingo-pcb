import http from 'node:http';
import net from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newBoard } from '@flamingo/engine';
import { Doc } from '../src/document.js';
import { startServer } from '../src/http.js';
import { dropOutsideConnections, isLoopbackAddress, listenLocal } from '../src/listen.js';
import { startRouter } from '../src/router.js';

const interfaces = Object.values(networkInterfaces()).flatMap((list) => list ?? []);
/** This machine's address on the network, standing in for "another device": absent on an offline machine. */
const lanAddress = interfaces.find((i) => !i.internal && i.family === 'IPv4')?.address;
const hasIpv6Loopback = interfaces.some((i) => i.internal && i.address === '::1');

const uiDistDir = join(tmpdir(), `flamingo-listen-no-ui-${process.pid}`);

/** GET over a fresh connection; resolves with the status, or the error code when no reply arrives. */
function get(host: string, port: number, path = '/', hostHeader?: string): Promise<number | string> {
  return new Promise((resolve) => {
    const req = http.get(
      { host, port, path, agent: false, headers: hostHeader ? { host: hostHeader } : {}, timeout: 3000 },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (err: NodeJS.ErrnoException) => resolve(err.code ?? err.message));
  });
}

const addressOf = (server: net.Server): string => (server.address() as net.AddressInfo).address;
const portOf = (server: net.Server): number => (server.address() as net.AddressInfo).port;
const close = (server: net.Server): Promise<void> => new Promise((r) => server.close(() => r()));

describe('isLoopbackAddress', () => {
  it('accepts only addresses of this machine', () => {
    for (const a of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1']) expect(isLoopbackAddress(a), a).toBe(true);
    for (const a of ['192.168.1.20', '10.0.0.5', '::ffff:192.168.1.20', 'fe80::1', '1270.0.0.1', '', undefined]) {
      expect(isLoopbackAddress(a), String(a)).toBe(false);
    }
  });
});

describe('board server', () => {
  it('binds loopback, on IPv4 and IPv6', async () => {
    const started = await startServer(new Doc(newBoard('a', 2)), 0, { uiDistDir });
    try {
      expect(addressOf(started.server)).toBe('127.0.0.1');
      expect(await get('127.0.0.1', started.port, '/api/board')).toBe(200);
      if (hasIpv6Loopback) expect(await get('::1', started.port, '/api/board')).toBe(200);
    } finally {
      await started.close();
    }
    expect(await get('127.0.0.1', started.port, '/api/board')).toBe('ECONNREFUSED');
    if (hasIpv6Loopback) expect(await get('::1', started.port, '/api/board')).toBe('ECONNREFUSED');
  });

  it.skipIf(!lanAddress)('refuses a connection to the network address', async () => {
    const started = await startServer(new Doc(newBoard('a', 2)), 0, { uiDistDir });
    try {
      expect(await get(lanAddress!, started.port, '/api/board')).toBe('ECONNREFUSED');
    } finally {
      await started.close();
    }
  });

  it('reports a port that another program holds on every interface as taken', async () => {
    // On macOS a loopback bind would succeed here and take the other program's local traffic.
    const other = net.createServer();
    await new Promise<void>((r) => other.listen(0, r));
    try {
      await expect(startServer(new Doc(newBoard('a', 2)), portOf(other), { uiDistDir })).rejects.toMatchObject({
        code: 'EADDRINUSE',
      });
    } finally {
      await close(other);
    }
  });
});

describe('router', () => {
  it('binds loopback, on IPv4 and IPv6, and refuses the network address', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flamingo-listen-router-'));
    const router = await startRouter(0, { dir });
    const port = portOf(router);
    try {
      expect(addressOf(router)).toBe('127.0.0.1');
      expect(await get('127.0.0.1', port, '/', 'flamingopcb.localhost')).toBe(200);
      if (hasIpv6Loopback) expect(await get('::1', port, '/', 'flamingopcb.localhost')).toBe(200);
      if (lanAddress) expect(await get(lanAddress, port, '/', 'flamingopcb.localhost')).toBe('ECONNREFUSED');
    } finally {
      await close(router);
      await rm(dir, { recursive: true, force: true });
    }
    if (hasIpv6Loopback) expect(await get('::1', port, '/', 'flamingopcb.localhost')).toBe('ECONNREFUSED');
  });
});

describe('a server that has to bind every interface (port 80 without root)', () => {
  it.skipIf(!lanAddress)('answers this machine and drops everyone else', async () => {
    const server = http.createServer((_req, res) => res.end('hi'));
    dropOutsideConnections(server);
    await new Promise<void>((r) => server.listen(0, r));
    try {
      expect(await get('127.0.0.1', portOf(server))).toBe(200);
      // Reaching the network address makes this machine's own network address the peer: not loopback.
      expect(await get(lanAddress!, portOf(server))).toBe('ECONNRESET');
    } finally {
      await close(server);
    }
  });
});

describe('listenLocal', () => {
  it('picks a free port for port 0 and reports it', async () => {
    const server = http.createServer((_req, res) => res.end('hi'));
    const listener = await listenLocal(server, 0);
    try {
      expect(listener.port).toBeGreaterThan(0);
      expect(listener.port).toBe(portOf(server));
      expect(listener.loopbackOnly).toBe(true);
    } finally {
      listener.stop();
      await close(server);
    }
  });
});
