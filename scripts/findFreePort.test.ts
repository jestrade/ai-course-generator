import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { findFreePort } from './findFreePort';

const open: Server[] = [];

function occupy(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      open.push(server);
      resolve((server.address() as { port: number }).port);
    });
  });
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

describe('findFreePort', () => {
  it('returns the requested port when it is free', async () => {
    const port = await occupy(0);
    open.pop()!.close();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(await findFreePort(port)).toBe(port);
  });

  it('skips to the next free port when the requested one is busy', async () => {
    const busy = await occupy(0);

    const port = await findFreePort(busy);

    expect(port).toBeGreaterThan(busy);
  });

  it('skips ports already handed out to another app', async () => {
    const port = await occupy(0);
    open.pop()!.close();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(await findFreePort(port, { exclude: [port] })).toBeGreaterThan(port);
  });

  it('gives up after the given number of attempts', async () => {
    const busy = await occupy(0);

    await expect(findFreePort(busy, { attempts: 1 })).rejects.toThrow(/No free port/);
  });
});
