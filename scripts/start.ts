// Starts the API and the web app, moving either one to the next free port when its
// preferred port is busy, and points the web proxy and APP_BASE_URL at the ports chosen.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { findFreePort } from './findFreePort';

if (existsSync('.env')) process.loadEnvFile('.env');

const DEFAULT_WEB_PORT = 5173;
const wantedApi = Number(process.env.PORT ?? 3000);
const wantedWeb = Number(process.env.WEB_PORT ?? DEFAULT_WEB_PORT);

const apiPort = await findFreePort(wantedApi);
const webPort = await findFreePort(wantedWeb, { exclude: [apiPort] });

const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(apiPort), API_URL: `http://127.0.0.1:${apiPort}` };

if (apiPort !== wantedApi) console.warn(`[start] Port ${wantedApi} is busy; API uses ${apiPort}.`);
if (webPort !== wantedWeb) {
  console.warn(`[start] Port ${wantedWeb} is busy; web app uses ${webPort}.`);
  // The API redirects to APP_BASE_URL after sign-in, so a local one must follow the web port.
  const base = process.env.APP_BASE_URL;
  if (!base || /^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(base)) {
    env.APP_BASE_URL = `http://localhost:${webPort}`;
    console.warn(
      `[start] APP_BASE_URL is now ${env.APP_BASE_URL}. Google sign-in only works if ` +
        `${env.APP_BASE_URL}/auth/google/callback is an authorized redirect URI.`,
    );
  }
}

const children = [
  spawn('npm', ['run', 'start', '--workspace', 'apps/api'], { env, stdio: 'inherit' }),
  spawn('npm', ['run', 'dev', '--workspace', 'apps/web', '--', '--port', String(webPort), '--strictPort'], {
    env,
    stdio: 'inherit',
  }),
];

console.log(`[start] API http://127.0.0.1:${apiPort}  ·  Web http://localhost:${webPort}`);

// If either app exits, stop the other so `npm start` never leaves half the stack running.
let stopping = false;
function stopAll(code: number) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
  process.exitCode = code;
}
for (const child of children) child.once('exit', (code) => stopAll(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stopAll(0));
