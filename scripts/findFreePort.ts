import { connect, createServer } from 'node:net';

export interface FindFreePortOptions {
  /** How many consecutive ports to try, starting at the requested one. */
  attempts?: number;
  /** Ports already promised to another process in this launch. */
  exclude?: number[];
}

// A port counts as busy if we cannot bind it, or if something already answers on it.
// The second check catches servers bound to another address (0.0.0.0, ::1) that a
// 127.0.0.1 bind would not collide with on macOS.
function canBind(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, host, () => server.close(() => resolve(true)));
  });
}

function answers(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    socket.setTimeout(300);
    socket.once('connect', () => {
      // On an ephemeral-range port the client can pick the target as its own source
      // port and "connect" to itself; that is not a server.
      const selfConnected = socket.localPort === socket.remotePort && socket.localAddress === socket.remoteAddress;
      socket.destroy();
      resolve(!selfConnected);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

export async function isPortFree(port: number): Promise<boolean> {
  // Sequential on purpose: a connect probe running alongside the bind probe would reach
  // the bind probe's own listener and report the port as busy.
  const [v4, v6] = await Promise.all([answers(port, '127.0.0.1'), answers(port, '::1')]);
  return !v4 && !v6 && (await canBind(port, '127.0.0.1'));
}

export async function findFreePort(start: number, options: FindFreePortOptions = {}): Promise<number> {
  const { attempts = 20, exclude = [] } = options;
  for (let port = start; port < start + attempts && port <= 65535; port++) {
    if (!exclude.includes(port) && (await isPortFree(port))) return port;
  }
  throw new Error(`No free port in ${start}-${start + attempts - 1}`);
}
