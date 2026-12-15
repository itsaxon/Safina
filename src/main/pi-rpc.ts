import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PiEvent, PiRuntimeSource } from '../shared/types';
import { customProviderExtensionPath, piEnvironment } from './text-credentials';
import { qwenTokenPlanExtensionPath } from './qwen-token-plan-sync';
import { findBundledPiRuntime, type BundledPiSearch } from './pi-runtime';
import { defaultWorkspaceDir } from './default-workspace';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const STDERR_LIMIT = 32_768;
const WINDOWS_CMD_EXTENSIONS = new Set(['.bat', '.cmd']);

export type RpcCommand = Record<string, unknown> & { type: string };

export type PiRpcOptions = {
  cwd: string;
  sessionFile?: string;
  sessionDir?: string;
  noSession?: boolean;
  model?: string;
  thinking?: string;
  binaryPath?: string;
  env?: NodeJS.ProcessEnv;
  onEvent?: (event: PiEvent) => void;
  onDiagnostic?: (message: string) => void;
  onExit?: (error: Error) => void;
};

export type PiRuntime = {
  binaryPath: string;
  source: PiRuntimeSource;
};

export type ResolvePiRuntimeOptions = BundledPiSearch & {
  /** Test hook; production uses PATH, the login shell and standard install paths. */
  findLocal?: () => string | undefined;
};

type PendingRequest = {
  command: string;
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function isWindowsCommandScript(filePath: string): boolean {
  return process.platform === 'win32' && WINDOWS_CMD_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function executableExtensions(): string[] {
  if (process.platform !== 'win32') return [''];
  const configured = process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD';
  const extensions = configured
    .split(';')
    .map((extension) => extension.trim().toLowerCase())
    .filter(Boolean);
  return extensions.length > 0 ? extensions : ['.com', '.exe', '.bat', '.cmd'];
}

function isExecutableFile(filePath: string): boolean {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findOnPath(command: string): string | undefined {
  const pathValue = process.env.PATH ?? process.env.Path ?? '';
  const directories = pathValue.split(path.delimiter).filter(Boolean);
  const hasExtension = path.extname(command).length > 0;
  const names = hasExtension
    ? [command]
    : process.platform === 'win32'
      ? executableExtensions().map((extension) => `${command}${extension}`)
      : [command];

  for (const directory of directories) {
    const normalizedDirectory = directory.trim().replace(/^"(.*)"$/, '$1');
    for (const name of names) {
      const candidate = path.resolve(normalizedDirectory, name);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return undefined;
}

function resolveExplicitBinary(command: string): string {
  const looksLikePath =
    path.isAbsolute(command) ||
    command.includes('/') ||
    command.includes('\\') ||
    path.extname(command).length > 0;

  if (looksLikePath) {
    const candidate = path.resolve(command);
    if (!isExecutableFile(candidate)) {
      throw new Error(`PI_BIN does not point to an executable file: ${candidate}`);
    }
    return candidate;
  }

  const found = findOnPath(command);
  if (!found) throw new Error(`PI_BIN command was not found on PATH: ${command}`);
  return found;
}

function quoteForCommandScript(value: string): string {
  if (/[\r\n"]/.test(value)) {
    throw new Error(`Cannot safely launch a Windows .cmd with this argument: ${JSON.stringify(value)}`);
  }
  if (value.includes('%')) {
    throw new Error('Cannot safely launch a Windows .cmd with a percent sign in its path or arguments');
  }
  return `"${value}"`;
}

/**
 * Standard install locations checked after PATH. The macOS installer places the
 * CLI in the user's agent directory, and Homebrew users often keep it on a PATH
 * that GUI-launched apps cannot see.
 */
export function piFallbackCandidates(platform: NodeJS.Platform, home: string): string[] {
  if (platform === 'win32') return [path.join(home, '.pi', 'agent', 'bin', 'pi.cmd')];
  return [
    path.join(home, '.pi', 'agent', 'bin', 'pi'),
    path.join(home, '.local', 'bin', 'pi'),
    '/opt/homebrew/bin/pi',
    '/usr/local/bin/pi',
  ];
}

function resolveLocalPiBinary(): string | undefined {
  const fromPath = findOnPath('pi');
  if (fromPath) return fromPath;

  // A macOS app launched from Finder inherits a minimal PATH. Read the login
  // shell once so pi installed through its script is still discovered.
  ensureUserPath();
  const fromUserPath = findOnPath('pi');
  if (fromUserPath) return fromUserPath;

  const home = process.env.USERPROFILE || os.homedir();
  for (const candidate of piFallbackCandidates(process.platform, home)) {
    if (isExecutableFile(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Resolve pi in this order: PI_BIN, a locally installed pi (PATH, login-shell
 * PATH, then the platform's standard install locations), and finally the
 * official runtime bundled with Safina.
 */
export function resolvePiRuntime(options: ResolvePiRuntimeOptions = {}): PiRuntime {
  const configured = nonEmptyString(process.env.PI_BIN);
  if (configured) {
    return { binaryPath: resolveExplicitBinary(configured), source: 'pi-bin' };
  }

  const local = options.findLocal ? options.findLocal() : resolveLocalPiBinary();
  if (local) return { binaryPath: local, source: 'local' };

  const bundled = findBundledPiRuntime(options);
  if (bundled) return { binaryPath: bundled.binaryPath, source: 'bundled' };

  throw new Error(
    'Could not find a pi runtime. Reinstall Safina to restore the bundled pi runtime, or set PI_BIN.',
  );
}

export function resolvePiBinary(): string {
  return resolvePiRuntime().binaryPath;
}

let userPathLoaded = false;

/**
 * Prepend the login shell's PATH on macOS and Linux. Only runs once and only
 * when a GUI launch cannot see the user's shell configuration.
 */
export function ensureUserPath(): void {
  if (userPathLoaded) return;
  userPathLoaded = true;
  if (process.platform === 'win32') return;

  const marker = '__SAFINA_PATH__';
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  let output: string;
  try {
    output = execFileSync(shell, ['-ilc', `printf '${marker}%s\\n' "$PATH"`], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return;
  }

  const line = output.split(/\r?\n/).reverse().find((row) => row.includes(marker));
  if (!line) return;
  const directories = line.slice(line.indexOf(marker) + marker.length)
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (!directories.length) return;
  const inherited = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  process.env.PATH = [...new Set([...directories, ...inherited])].join(path.delimiter);
}

function resolveManagedNodeLaunch(
  binaryPath: string,
): { cliPath: string; installRoot: string } | null {
  try {
    const binDir = path.dirname(binaryPath);
    const launcherPath = path.join(binDir, 'pi-launcher.js');
    if (!fs.existsSync(launcherPath)) return null;
    const agentDir = path.dirname(binDir);
    const installRoot = path.join(agentDir, 'install');
    const currentFile = path.join(installRoot, 'current-version');
    if (!fs.existsSync(currentFile)) return null;
    const currentVersion = fs.readFileSync(currentFile, 'utf8').trim();
    if (!currentVersion || currentVersion === '.' || currentVersion === '..') return null;
    const packageDir = path.join(
      installRoot,
      'releases',
      currentVersion,
      'node_modules',
      '@earendil-works',
      'pi-coding-agent',
    );
    const pkgPath = path.join(packageDir, 'package.json');
    if (!fs.existsSync(pkgPath)) return null;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      bin?: string | Record<string, string>;
    };
    const binRel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.pi;
    if (!binRel) return null;
    const cliPath = path.resolve(packageDir, binRel);
    if (!fs.existsSync(cliPath)) return null;
    return { cliPath, installRoot };
  } catch {
    return null;
  }
}

function spawnPiProcess(
  binaryPath: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): ChildProcess {
  const common: Parameters<typeof spawn>[2] = {
    cwd: options.cwd,
    env: options.env,
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  };

  // Fast path: bypass cmd.exe + pi-launcher.js double-spawn on Windows managed installs.
  // On macOS the managed `pi` script resolves its own Node runtime, so run it as-is.
  const direct = process.platform === 'win32' ? resolveManagedNodeLaunch(binaryPath) : null;
  if (direct) {
    return spawn('node', [direct.cliPath, ...args], {
      ...common,
      env: { ...options.env, PI_MANAGED_INSTALL_ROOT: direct.installRoot },
    });
  }

  if (isWindowsCommandScript(binaryPath)) {
    const commandShell = process.env.ComSpec || `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\cmd.exe`;
    const command = [binaryPath, ...args].map(quoteForCommandScript).join(' ');
    // cmd.exe needs one additional outer quote pair when the command itself
    // starts with a quoted executable path.
    return spawn(commandShell, ['/d', '/s', '/v:off', '/c', `"${command}"`], {
      ...common,
      windowsVerbatimArguments: true,
    });
  }

  return spawn(binaryPath, args, common);
}

function runPiCommand(
  binaryPath: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  env = process.env,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawnPiProcess(binaryPath, args, { cwd, env });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve({ stdout, stderr });
    };

    const timer = setTimeout(() => {
      child.kill();
      finish(new Error(`Timed out after ${timeoutMs}ms running: ${path.basename(binaryPath)} ${args.join(' ')}`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 1_000_000) {
        stdout = stdout.slice(-1_000_000);
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 1_000_000) {
        stderr = stderr.slice(-1_000_000);
      }
    });
    child.once('error', (error) => finish(error));
    child.once('close', (code, signal) => {
      if (code === 0) {
        finish();
        return;
      }
      const detail = stderr.trim();
      finish(
        new Error(
          `pi command failed (code=${String(code)}, signal=${String(signal)})${detail ? `: ${detail}` : ''}`,
        ),
      );
    });
  });
}

export async function runPiCli(
  args: string[],
  options?: { cwd?: string; timeoutMs?: number; binaryPath?: string },
): Promise<{ stdout: string; stderr: string }> {
  const binaryPath = options?.binaryPath ?? resolvePiBinary();
  const cwd = options?.cwd || defaultWorkspaceDir();
  const timeoutMs = options?.timeoutMs ?? 120_000;
  return runPiCommand(binaryPath, args, cwd, timeoutMs);
}

const versionCache = new Map<string, Promise<string | undefined>>();

export function getPiVersion(binaryPath = resolvePiBinary()): Promise<string | undefined> {
  const cached = versionCache.get(binaryPath);
  if (cached) return cached;

  const request = runPiCommand(binaryPath, ['--version'], process.cwd(), 10_000)
    .then(({ stdout, stderr }) => {
      const combined = `${stdout}\n${stderr}`;
      return combined
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
    })
    .catch(() => undefined);

  versionCache.set(binaryPath, request);
  return request;
}

export async function runPiListModels(binaryPath = resolvePiBinary()): Promise<string> {
  const args = ['--list-models'];
  const customExtension = customProviderExtensionPath();
  if (customExtension) args.push('--extension', customExtension);
  const tokenPlanExtension = qwenTokenPlanExtensionPath();
  if (tokenPlanExtension) args.push('--extension', tokenPlanExtension);
  const { stdout } = await runPiCommand(binaryPath, args, defaultWorkspaceDir(), 15_000, piEnvironment());
  return stdout;
}

export type PiPrintOptions = {
  cwd?: string;
  provider?: string;
  model?: string;
  systemPrompt?: string;
  prompt: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  binaryPath?: string;
};

function sanitizeCliArg(value: string): string {
  return value.replace(/[\r\n"%]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function killAuxiliaryChild(child: ChildProcess): void {
  if (child.exitCode !== null) return;
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  if (process.platform === 'win32' && child.pid) {
    const taskkill = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    try {
      execFile(taskkill, ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 5_000,
      });
    } catch {
      /* ignore */
    }
  }
}

/**
 * Run a lightweight ephemeral one-shot completion via `pi --print` with tools,
 * extensions, MCP, skills, context files, and session persistence disabled.
 * The prompt is piped through stdin so arbitrary Unicode, quotes, newlines, and
 * percent signs never touch cmd.exe argument parsing.
 */
export function runPiPrintPrompt(options: PiPrintOptions): Promise<string> {
  if (options.signal?.aborted) {
    return Promise.reject(new Error('Aborted'));
  }

  const binaryPath = options.binaryPath ?? resolvePiBinary();
  const cwd = options.cwd || defaultWorkspaceDir();
  const timeoutMs = options.timeoutMs ?? 25_000;

  const args = [
    '--print',
    '--no-session',
    '--no-tools',
    '--no-extensions',
    '--no-mcp',
    '--no-skills',
    '--no-prompt-templates',
    '--no-themes',
    '--no-context-files',
    '--offline',
    '--thinking',
    'off',
  ];

  const customExtension = customProviderExtensionPath();
  if (customExtension) args.push('--extension', customExtension);
  const tokenPlanExtension = qwenTokenPlanExtensionPath();
  if (tokenPlanExtension) args.push('--extension', tokenPlanExtension);

  const rawModel = options.model?.trim();
  const rawProvider = options.provider?.trim();
  if (rawModel) {
    const safeProvider = rawProvider ? sanitizeCliArg(rawProvider) : '';
    let modelId = sanitizeCliArg(rawModel);
    if (safeProvider && modelId.startsWith(`${safeProvider}/`)) {
      modelId = modelId.slice(safeProvider.length + 1);
    }
    if (safeProvider && modelId) {
      args.push('--provider', safeProvider, '--model', modelId);
    } else if (modelId) {
      args.push('--model', modelId);
    }
  }

  const safeSystem = options.systemPrompt ? sanitizeCliArg(options.systemPrompt) : '';
  if (safeSystem) {
    args.push('--system-prompt', safeSystem);
  }

  return new Promise((resolve, reject) => {
    const child = spawnPiProcess(binaryPath, args, {
      cwd,
      env: piEnvironment({ ...process.env, PI_OFFLINE: '1' }),
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve(stdout);
    };

    const onAbort = (): void => {
      killAuxiliaryChild(child);
      finish(new Error('Aborted'));
    };

    const timer = setTimeout(() => {
      killAuxiliaryChild(child);
      finish(new Error(`Timed out after ${timeoutMs}ms waiting for pi --print`));
    }, timeoutMs);

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    child.stdin?.on('error', () => {
      /* ignore EPIPE if process exited early */
    });
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 262_144) {
        stdout = stdout.slice(-262_144);
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 65_536) {
        stderr = stderr.slice(-65_536);
      }
    });
    child.once('error', (error) => finish(error));
    child.once('close', (code, signal) => {
      if (code === 0) {
        finish();
        return;
      }
      const detail = stderr.trim();
      finish(
        new Error(
          `pi --print failed (code=${String(code)}, signal=${String(signal)})${detail ? `: ${detail.slice(-1_000)}` : ''}`,
        ),
      );
    });

    try {
      child.stdin?.end(options.prompt, 'utf8');
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export class PiRpc {
  private readonly options: PiRpcOptions;
  private readonly requestedBinaryPath?: string;
  private child: ChildProcess | undefined;
  private stderr = '';
  private stdoutBytes: Buffer = Buffer.alloc(0);
  private readonly pending = new Map<string, PendingRequest>();
  private readonly eventListeners = new Set<(event: PiEvent) => void>();
  private requestCounter = 0;
  private startPromise: Promise<void> | undefined;
  private closePromise: Promise<void> | undefined;
  private exitError: Error | undefined;
  private expectedExit = false;
  private started = false;

  constructor(options: PiRpcOptions) {
    this.options = options;
    this.requestedBinaryPath = options.binaryPath;
  }

  get hasPendingRequests(): boolean {
    return this.pending.size > 0;
  }

  async start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.startInternal();
    return this.startPromise;
  }

  private async startInternal(): Promise<void> {
    if (this.started) throw new Error('pi RPC process has already been started');

    const binaryPath = this.requestedBinaryPath ?? resolvePiBinary();
    // pi runs under Node and cannot load files inside Electron's app.asar.
    const extension = process.resourcesPath && __dirname.includes('app.asar' + path.sep)
      ? path.join(process.resourcesPath, 'pi-thinking.cjs')
      : path.join(__dirname, 'pi-thinking.js');
    const args = ['--mode', 'rpc', '--extension', extension];
    const customExtension = customProviderExtensionPath();
    if (customExtension) args.push('--extension', customExtension);
    const tokenPlanExtension = qwenTokenPlanExtensionPath();
    if (tokenPlanExtension) args.push('--extension', tokenPlanExtension);
    if (this.options.sessionDir) args.push('--session-dir', this.options.sessionDir);
    if (this.options.sessionFile) {
      args.push('--session', this.options.sessionFile);
    } else if (this.options.noSession) {
      args.push('--no-session');
    }
    if (this.options.model) args.push('--model', this.options.model);
    if (this.options.thinking) args.push('--thinking', this.options.thinking);

    const child = spawnPiProcess(binaryPath, args, {
      cwd: this.options.cwd,
      env: piEnvironment(this.options.env),
    });
    this.child = child;
    this.started = true;

    child.stdout?.on('data', (chunk: Buffer) => this.consumeStdout(chunk));
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      this.stderr = `${this.stderr}${text}`.slice(-STDERR_LIMIT);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) this.options.onDiagnostic?.(line.trim());
      }
    });
    child.stdin?.on('error', (error) => {
      if (this.expectedExit) return;
      this.fail(new Error(`pi RPC stdin failed: ${error.message}${this.stderrDetail()}`));
    });
    child.stdout?.on('error', (error) => {
      if (this.expectedExit) return;
      this.fail(new Error(`pi RPC stdout failed: ${error.message}${this.stderrDetail()}`));
    });
    child.once('error', (error) => {
      this.fail(new Error(`Failed to start pi (${binaryPath}): ${error.message}${this.stderrDetail()}`));
    });
    child.once('exit', (code, signal) => {
      this.handleExit(code, signal);
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`Timed out starting pi RPC process: ${binaryPath}`));
      }, 10_000);

      child.once('spawn', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      });
      child.once('error', (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Failed to start pi (${binaryPath}): ${error.message}${this.stderrDetail()}`));
      });
    });
  }

  onEvent(listener: (event: PiEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  async send<T = unknown>(command: RpcCommand, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Promise<T> {
    if (!this.started) throw new Error('pi RPC client has not been started');
    if (this.exitError) throw this.exitError;
    if (!this.child || this.child.exitCode !== null || this.child.killed) {
      throw new Error(`pi RPC process is not running${this.stderrDetail()}`);
    }

    const id = `safina_${++this.requestCounter}`;
    const payload = { ...command, id };
    const response = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout waiting for ${command.type} response${this.stderrDetail()}`));
      }, timeoutMs);

      this.pending.set(id, {
        command: command.type,
        resolve,
        reject,
        timer,
      });
    });

    try {
      // Attach the rejection handler immediately. With a large image the pipe
      // can still be draining when pi exits or the request timeout expires.
      const [, data] = await Promise.all([this.writeRecord(payload), response]);
      return data as T;
    } catch (error) {
      const pending = this.pending.get(id);
      if (pending) {
        clearTimeout(pending.timer);
        this.pending.delete(id);
        pending.reject(error instanceof Error ? error : new Error(String(error)));
      }
      throw error;
    }
  }

  async sendExtensionResponse(response: Record<string, unknown>): Promise<void> {
    if (!this.started || this.exitError) return;
    try {
      await this.writeRecord({ type: 'extension_ui_response', ...response });
    } catch (error) {
      this.options.onDiagnostic?.(
        `Could not send extension UI response: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  getStderr(): string {
    return this.stderr;
  }

  async close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closePromise = this.closeInternal();
    return this.closePromise;
  }

  private async closeInternal(): Promise<void> {
    this.expectedExit = true;
    const child = this.child;
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) {
      this.rejectAll(new Error('pi RPC session was closed'));
      this.child = undefined;
      return;
    }

    const exitPromise = this.waitForExit(child, 1_500);
    try {
      child.stdin?.end();
    } catch {
      // The process may already have gone away.
    }

    const exitedGracefully = await exitPromise;
    if (!exitedGracefully && child.exitCode === null) {
      if (process.platform === 'win32') {
        const killedTree = await this.killProcessTree(child);
        if (!killedTree) {
          try {
            child.kill('SIGKILL');
          } catch {
            // Nothing else can be done for this process.
          }
        }
        await this.waitForExit(child, 2_000);
      } else {
        try {
          child.kill('SIGTERM');
        } catch {
          // Fall through to SIGKILL below.
        }
        const exitedAfterTerm = await this.waitForExit(child, 750);
        if (!exitedAfterTerm && child.exitCode === null) {
          try {
            child.kill('SIGKILL');
          } catch {
            // Nothing else can be done for this process.
          }
        }
      }
    }

    if (child.exitCode === null) {
      const exitedAfterKill = await this.waitForExit(child, 2_000);
      if (!exitedAfterKill && child.exitCode === null) {
        if (process.platform === 'win32') {
          await this.killProcessTree(child);
        } else {
          try {
            child.kill('SIGKILL');
          } catch {
            // Nothing else can be done for this process.
          }
        }
      }
    }

    this.rejectAll(new Error('pi RPC session was closed'));
    this.child = undefined;
  }

  private async killProcessTree(child: ChildProcess): Promise<boolean> {
    if (process.platform !== 'win32' || !child.pid) return false;
    const taskkill = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    return new Promise<boolean>((resolve) => {
      execFile(
        taskkill,
        ['/pid', String(child.pid), '/T', '/F'],
        { windowsHide: true, timeout: 10_000 },
        (error) => resolve(!error),
      );
    });
  }

  private waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (exited: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.removeListener('exit', onExit);
        resolve(exited);
      };
      const onExit = (): void => finish(true);
      const timer = setTimeout(() => finish(false), timeoutMs);
      child.once('exit', onExit);
    });
  }

  private consumeStdout(chunk: Buffer): void {
    this.stdoutBytes = this.stdoutBytes.length === 0 ? chunk : Buffer.concat([this.stdoutBytes, chunk]);
    let newlineIndex = this.stdoutBytes.indexOf(0x0a);
    while (newlineIndex !== -1) {
      let line = this.stdoutBytes.subarray(0, newlineIndex);
      this.stdoutBytes = this.stdoutBytes.subarray(newlineIndex + 1);
      if (line.length > 0 && line[line.length - 1] === 0x0d) {
        line = line.subarray(0, line.length - 1);
      }
      if (line.length > 0) this.handleLine(line.toString('utf8'));
      newlineIndex = this.stdoutBytes.indexOf(0x0a);
    }
  }

  private handleLine(line: string): void {
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      this.options.onDiagnostic?.(`Ignoring malformed JSON from pi stdout: ${line.slice(0, 500)}`);
      return;
    }

    if (!isRecord(record) || typeof record.type !== 'string') {
      this.options.onDiagnostic?.('Ignoring stdout record without a type');
      return;
    }

    if (record.type === 'response') {
      const id = nonEmptyString(record.id);
      if (!id) {
        this.options.onDiagnostic?.('pi returned a command response without an id');
        return;
      }
      const pending = this.pending.get(id);
      if (!pending) {
        this.options.onDiagnostic?.(`Dropping response for unknown request ${id}`);
        return;
      }
      this.pending.delete(id);
      clearTimeout(pending.timer);

      if (record.success === true) {
        pending.resolve(record.data);
      } else {
        const message = nonEmptyString(record.error) ?? `Unknown ${pending.command} error`;
        pending.reject(new Error(message));
      }
      return;
    }

    const event = record as PiEvent;
    // Listeners may unsubscribe while the event is being dispatched.
    for (const listener of Array.from(this.eventListeners)) {
      try {
        listener(event);
      } catch (error) {
        this.options.onDiagnostic?.(
          `Event listener failed for ${event.type}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    try {
      this.options.onEvent?.(event);
    } catch (error) {
      this.options.onDiagnostic?.(
        `Event handler failed for ${event.type}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Write a one-way protocol record (such as extension_ui_response) without expecting a correlated response. */
  async sendUnchecked(record: Record<string, unknown>): Promise<void> {
    if (!this.child || this.exitError) {
      throw new Error('pi RPC process is not running');
    }
    await this.writeRecord(record);
  }

  private async writeRecord(record: Record<string, unknown>): Promise<void> {
    const stdin = this.child?.stdin;
    if (!stdin || stdin.destroyed || !stdin.writable) {
      return Promise.reject(new Error(`pi RPC stdin is not writable${this.stderrDetail()}`));
    }

    const line = `${JSON.stringify(record)}\n`;
    return new Promise((resolve, reject) => {
      let callbackDone = false;
      let drained = true;
      let settled = false;

      const cleanup = (): void => {
        stdin.removeListener('drain', onDrain);
        stdin.removeListener('error', onError);
        stdin.removeListener('close', onClose);
      };
      const settle = (error?: Error): void => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve();
      };
      const maybeSettle = (): void => {
        if (callbackDone && drained) settle();
      };
      const onDrain = (): void => {
        drained = true;
        maybeSettle();
      };
      const onError = (error: Error): void => settle(error);
      const onClose = (): void => settle(new Error('pi RPC stdin closed before the command was written'));

      stdin.once('drain', onDrain);
      stdin.once('error', onError);
      stdin.once('close', onClose);

      try {
        const writable = stdin.write(line, 'utf8', (error) => {
          if (error) {
            settle(error);
            return;
          }
          callbackDone = true;
          maybeSettle();
        });
        if (!writable) drained = false;
      } catch (error) {
        settle(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private handleExit(code: number | null, signal: NodeJS.Signals | null): void {
    const error = new Error(
      `pi RPC process exited (code=${String(code)}, signal=${String(signal)})${this.stderrDetail()}`,
    );
    if (this.expectedExit) {
      this.rejectAll(new Error('pi RPC session was closed'));
      return;
    }
    this.fail(error);
  }

  private fail(error: Error): void {
    if (this.exitError) return;
    this.exitError = error;
    this.rejectAll(error);
    this.options.onExit?.(error);
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  private stderrDetail(): string {
    const detail = this.stderr.trim();
    if (!detail) return '';
    return `\nstderr: ${detail.slice(-4_000)}`;
  }
}
