/** Runs wrangler on this machine only: no login, nothing sent anywhere, and nothing left running. */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER = fileURLToPath(new URL('..', import.meta.url));
const WRANGLER = join(SERVER, 'node_modules', '.bin', 'wrangler');

export const temporary = () => mkdtemp(join(tmpdir(), 'nsr-live-'));
export const remove = (folder: string) => rm(folder, { recursive: true, force: true });

const taken = (port: number) =>
  new Promise<boolean>((done) => {
    const probe = connect(port, '127.0.0.1');
    probe.once('connect', () => (probe.destroy(), done(true))).once('error', () => done(false));
  });

export interface Running {
  stop(): Promise<void>;
}

/** Starts `wrangler <args>` on 127.0.0.1:port. `home` holds its configuration and the list of local Workers. */
export async function start(args: string[], port: number, home: string, cwd = SERVER): Promise<Running> {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env['PATH'],
    HOME: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    WRANGLER_REGISTRY_PATH: join(home, 'registry'),
    WRANGLER_LOG_PATH: join(home, 'logs'),
    WRANGLER_SEND_METRICS: 'false',
    CLOUDFLARE_CF_FETCH_ENABLED: 'false',
    CI: 'true',
  };
  if (await taken(port)) throw new Error(`Port ${port} is in use.`);
  // A server that could not start still accepts connections, and would be waited for without end.
  const answers = () => fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
  // A group of its own, so that the runtime behind wrangler is stopped with it.
  // `pages dev` has no --inspector-ip; its inspector listens on this machine only as well.
  const local = ['--ip', '127.0.0.1', '--port', String(port), ...(args[0] === 'dev' ? ['--inspector-ip', '127.0.0.1'] : [])];
  const child = spawn(WRANGLER, [...args, ...local], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output = (output + data).slice(-4000)));
  const gone = new Promise<void>((done) => child.once('close', () => done()));
  let running = true;
  void gone.then(() => (running = false));
  const signal = (name: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, name);
    } catch {
      // Nothing left of it.
    }
  };
  const stop = async () => {
    signal('SIGTERM');
    const forced = setTimeout(() => signal('SIGKILL'), 5000);
    await gone;
    clearTimeout(forced);
    signal('SIGKILL');
  };
  process.once('exit', () => signal('SIGKILL'));
  for (const end = Date.now() + 90_000; Date.now() < end; ) {
    if (!running) break;
    if (await answers()) return { stop };
    await new Promise((done) => setTimeout(done, 200));
  }
  await stop();
  throw new Error(`wrangler ${args.join(' ')} did not start:\n${output}`);
}
