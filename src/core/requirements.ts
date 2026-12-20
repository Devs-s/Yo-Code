/**
 * Works out what a file needs in order to really work: environment
 * variables, external programs, network hosts, third-party packages,
 * credentials, config files and placeholder values that must be replaced.
 */
import type { Family } from './languages';
import { unique } from './text';

export interface Requirements {
  envVars: string[];
  tools: string[];
  hosts: string[];
  packages: string[];
  configFiles: string[];
  ports: string[];
  credentials: string[];
  placeholders: string[];
  mockNames: string[];
}

const NODE_BUILTINS = new Set([
  'fs', 'path', 'os', 'crypto', 'http', 'https', 'http2', 'child_process', 'util', 'events', 'stream', 'url', 'zlib', 'assert', 'buffer', 'net',
  'readline', 'timers', 'vm', 'worker_threads', 'perf_hooks', 'process', 'module', 'tls', 'dns', 'cluster', 'string_decoder', 'querystring',
  'v8', 'dgram', 'tty', 'constants', 'repl', 'inspector', 'vscode', 'electron',
]);

const PY_STDLIB = new Set([
  'abc', 'argparse', 'array', 'ast', 'asyncio', 'base64', 'bisect', 'builtins', 'calendar', 'collections', 'concurrent', 'contextlib', 'copy', 'csv',
  'ctypes', 'dataclasses', 'datetime', 'decimal', 'difflib', 'email', 'enum', 'errno', 'fnmatch', 'fractions', 'functools', 'gc', 'getpass', 'glob',
  'gzip', 'hashlib', 'heapq', 'hmac', 'html', 'http', 'importlib', 'inspect', 'io', 'ipaddress', 'itertools', 'json', 'logging', 'math', 'mimetypes',
  'multiprocessing', 'numbers', 'operator', 'os', 'pathlib', 'pickle', 'platform', 'pprint', 'queue', 'random', 're', 'secrets', 'select', 'shlex',
  'shutil', 'signal', 'socket', 'sqlite3', 'ssl', 'stat', 'statistics', 'string', 'struct', 'subprocess', 'sys', 'tarfile', 'tempfile', 'textwrap',
  'threading', 'time', 'timeit', 'tkinter', 'traceback', 'types', 'typing', 'unittest', 'urllib', 'uuid', 'warnings', 'weakref', 'xml', 'zipfile',
  'zlib', '__future__', 'configparser', 'codecs', 'locale', 'getopt', 'cmd', 'curses', 'sched', 'selectors', 'smtplib', 'tomllib',
]);

const IGNORED_HOSTS = /(?:^|\.)(?:w3\.org|schemas\.\w+|json-schema\.org|xmlns|example\.(?:com|org|net)|apache\.org|creativecommons\.org|gnu\.org|mozilla\.org|github\.io|npmjs\.org)$/i;
const COMMON_ENV = new Set(['HOME', 'PATH', 'PWD', 'USER', 'SHELL', 'TERM', 'LANG', 'TMPDIR', 'TEMP', 'TMP', 'IFS', 'OLDPWD', 'HOSTNAME', 'UID', 'EUID', 'RANDOM', 'LINENO', 'BASH_SOURCE']);

function collect(text: string, re: RegExp, group = 1, limit = 12): string[] {
  const out: string[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = re.exec(text)) !== null && guard++ < 400) {
    if (m[group]) {
      out.push(m[group]);
    }
    if (m[0].length === 0) {
      re.lastIndex++;
    }
  }
  return unique(out).slice(0, limit);
}

function normalizePackage(spec: string, family: Family): string | null {
  if (family === 'js') {
    if (/^(?:\.|\/|node:|@\/|~|#)/.test(spec) || /^[a-z]+:/.test(spec)) {
      return null;
    }
    const parts = spec.split('/');
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    return NODE_BUILTINS.has(name) ? null : name;
  }
  if (family === 'py') {
    if (spec.startsWith('.')) {
      return null;
    }
    const top = spec.split('.')[0];
    return PY_STDLIB.has(top) ? null : top;
  }
  if (family === 'go') {
    const parts = spec.split('/');
    return parts[0].includes('.') ? parts.slice(0, 3).join('/') : null;
  }
  if (family === 'rust') {
    return ['std', 'core', 'alloc', 'crate', 'self', 'super'].includes(spec) ? null : spec;
  }
  return null;
}

export function extractRequirements(code: string, family: Family, imports: string[]): Requirements {
  const envVars = unique([
    ...collect(code, /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g),
    ...collect(code, /process\.env\[\s*['"]([A-Za-z_]\w*)['"]\s*\]/g),
    ...collect(code, /os\.environ(?:\.get)?\s*[([]\s*['"]([A-Za-z_]\w*)['"]/g),
    ...collect(code, /\bos\.getenv\(\s*['"]([A-Za-z_]\w*)['"]/g),
    ...collect(code, /\b(?:std::)?getenv\(\s*["']([^"']+)["']/g),
    ...collect(code, /System\.getenv\(\s*"([^"]+)"/g),
    ...collect(code, /env::var\(\s*"([^"]+)"/g),
    ...collect(code, /\bENV\[\s*['"]([^'"]+)['"]\s*\]/g),
    ...collect(code, /GetEnvironmentVariable\(\s*"([^"]+)"/g),
    ...collect(code, /os\.Getenv\(\s*"([^"]+)"/g),
    ...(family === 'shell' ? collect(code, /\$\{?([A-Z][A-Z0-9_]{3,})\}?/g).filter((v) => !COMMON_ENV.has(v)) : []),
  ]).slice(0, 10);

  const tools = unique([
    ...collect(code, /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync)\(\s*['"`]([\w./-]+)/g),
    ...collect(code, /subprocess\.(?:run|call|Popen|check_output|check_call)\(\s*\[?\s*['"]([\w./-]+)/g),
    ...collect(code, /os\.system\(\s*['"]([\w./-]+)/g),
    ...collect(code, /exec\.Command\(\s*"([\w./-]+)"/g),
    ...collect(code, /Command::new\(\s*"([\w./-]+)"/g),
    ...collect(code, /ProcessBuilder\(\s*"([\w./-]+)"/g),
    ...collect(code, /Process\.Start\(\s*"([\w./-]+)"/g),
  ]).slice(0, 6);

  const hosts = unique(collect(code, /https?:\/\/([A-Za-z0-9.-]+\.[A-Za-z]{2,}|localhost|127\.0\.0\.1)(?::(\d+))?/g, 1, 20))
    .filter((h) => !IGNORED_HOSTS.test(h))
    .slice(0, 5);

  const ports = unique([
    ...collect(code, /\.listen\(\s*(\d{2,5})\b/g),
    ...collect(code, /\bport\s*[:=]\s*(\d{2,5})\b/gi),
    ...collect(code, /localhost:(\d{2,5})/g),
  ]).slice(0, 3);

  const packages = unique(imports.map((i) => normalizePackage(i, family)).filter((p): p is string => p !== null)).slice(0, 8);

  const configFiles = collect(code, /['"]([\w./\\-]+\.(?:json|ya?ml|toml|ini|env|cfg|conf|properties))['"]/gi, 1, 6).filter((f) => !/package\.json|tsconfig|\.vscode/i.test(f));

  const credentials = unique(
    collect(code, /\b(api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|bearer|password|passwd|private[_-]?key)\b/gi, 1, 6).map((c) => c.toLowerCase())
  ).slice(0, 3);

  const placeholders = collect(code, /["'](YOUR[_ -][A-Z0-9_ -]{2,30}|<your[^>"']{2,30}>|change[_-]?me|REPLACE[_-]?ME|insert[_ -][\w ]{1,20}here|xxx+|your[_-]api[_-]key)["']/gi, 1, 4);

  const mockNames = unique(collect(code, /\b((?:mock|fake|dummy|stub|placeholder|sample)[A-Z_][A-Za-z0-9_]*|[a-z]+(?:Mock|Fake|Dummy|Stub)\b)/g, 1, 10)).slice(0, 4);

  return { envVars, tools, hosts, packages, configFiles, ports, credentials, placeholders, mockNames };
}
