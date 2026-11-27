import type { UserDto } from '@coursegen/shared';
import { vi } from 'vitest';

export interface FakeResponse {
  status: number;
  body?: unknown;
}

export type FakeRoutes = Record<string, FakeResponse | ((init?: RequestInit) => FakeResponse)>;

/** Replaces `fetch` with a router keyed by "METHOD /path". Unknown routes return 404. */
export function stubApi(routes: FakeRoutes) {
  const calls: { key: string; init?: RequestInit }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${init?.method ?? 'GET'} ${url.pathname}${url.search}`;
    calls.push({ key, init });
    const route = routes[key];
    const response = typeof route === 'function' ? route(init) : (route ?? { status: 404 });
    return new Response(response.body === undefined ? null : JSON.stringify(response.body), {
      status: response.status,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export const makeUser = (overrides: Partial<UserDto> = {}): UserDto => ({
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ana@example.com',
  name: 'Ana',
  avatarUrl: null,
  role: 'student',
  active: true,
  ...overrides,
});
