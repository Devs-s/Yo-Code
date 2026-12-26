/**
 * Self-update from GitHub releases. Pure Node (no VS Code) so it can be tested
 * against a local server.
 *
 * Why not the GitHub API? It allows only 60 unauthenticated requests per hour
 * per IP address, which shared networks exhaust. The plain release URLs have no
 * such limit:
 *   <base>/<owner>/<repo>/releases/latest            -> redirects to .../releases/tag/<tag>
 *   <base>/<owner>/<repo>/releases/download/<tag>/<asset>
 *
 * Safety: HTTPS only (plain HTTP is allowed solely for localhost in tests), only
 * GitHub hosts, size limit, optional SHA-256 check, and the downloaded .vsix is
 * opened and must be this extension (same name and publisher) at the tagged version.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

interface ParsedVersion {
  nums: number[];
  pre: string;
}

export function parseVersion(value: string): ParsedVersion | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(value.trim());
  return m ? { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? '' } : null;
}

/** Negative when a < b, positive when a > b, 0 when equal. Pre-releases sort before the release. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) {
    return 0;
  }
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) {
      return pa.nums[i] - pb.nums[i];
    }
  }
  if (pa.pre === pb.pre) {
    return 0;
  }
  if (!pa.pre) {
    return 1;
  }
  if (!pb.pre) {
    return -1;
  }
  return pa.pre < pb.pre ? -1 : 1;
}

export const isNewer = (candidate: string, current: string): boolean => compareVersions(candidate, current) > 0;

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export interface HttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

export interface GetOptions {
  followRedirects?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
}

export interface HttpClient {
  get(url: string, options?: GetOptions): Promise<HttpResponse>;
}

const GITHUB_HOST = /^(?:github\.com|(?:[\w-]+\.)*githubusercontent\.com)$/i;
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1)$/i;

export function isAllowedUrl(url: URL, allowLocalhost: boolean): boolean {
  if (url.protocol === 'https:') {
    return GITHUB_HOST.test(url.hostname) || (allowLocalhost && LOCAL_HOST.test(url.hostname));
  }
  return allowLocalhost && url.protocol === 'http:' && LOCAL_HOST.test(url.hostname);
}

export class NodeHttpClient implements HttpClient {
  constructor(private readonly allowLocalhost = false) {}

  get(url: string, options: GetOptions = {}, redirects = 0): Promise<HttpResponse> {
    const { followRedirects = true, maxBytes = 64 * 1024 * 1024, timeoutMs = 30_000 } = options;
    return new Promise((resolve, reject) => {
      let settled = false;
      const ok = (value: HttpResponse): void => {
        if (!settled) {
          settled = true;
          resolve(value);
        }
      };
      const bad = (error: unknown): void => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      };
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        bad(new Error(`Invalid URL: ${url}`));
        return;
      }
      if (!isAllowedUrl(target, this.allowLocalhost)) {
        bad(new Error(`Blocked: ${target.origin} is not an allowed update host.`));
        return;
      }
      const client = target.protocol === 'https:' ? https : http;
      const req = client.get(
        target,
        { headers: { 'User-Agent': 'yo-code-updater', Accept: '*/*' }, timeout: timeoutMs },
        (res) => {
          const status = res.statusCode ?? 0;
          res.on('error', bad);
          if (followRedirects && [301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            if (redirects >= 5) {
              bad(new Error('Too many redirects.'));
              return;
            }
            this.get(new URL(res.headers.location, target).toString(), options, redirects + 1).then(ok, bad);
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              bad(new Error('Download is larger than allowed.'));
              res.destroy();
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => ok({ status, headers: res.headers, body: Buffer.concat(chunks) }));
        }
      );
      req.on('timeout', () => {
        bad(new Error('Request timed out.'));
        req.destroy();
      });
      req.on('error', bad);
    });
  }
}

// ---------------------------------------------------------------------------
// ZIP (just enough to read one file out of a .vsix)
// ---------------------------------------------------------------------------

/** Returns the uncompressed bytes of `entryName`, or null when it is not in the archive. */
export function readZipEntry(zip: Buffer, entryName: string): Buffer | null {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error('Not a zip archive.');
  }
  const entries = zip.readUInt16LE(eocd + 10);
  let pos = zip.readUInt32LE(eocd + 16);
  if (pos === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported.');
  }
  for (let n = 0; n < entries; n++) {
    if (zip.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('Corrupt zip directory.');
    }
    const method = zip.readUInt16LE(pos + 10);
    const compressed = zip.readUInt32LE(pos + 20);
    const nameLen = zip.readUInt16LE(pos + 28);
    const extraLen = zip.readUInt16LE(pos + 30);
    const commentLen = zip.readUInt16LE(pos + 32);
    const localOffset = zip.readUInt32LE(pos + 42);
    const name = zip.toString('utf8', pos + 46, pos + 46 + nameLen);
    if (name === entryName) {
      if (zip.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new Error('Corrupt zip entry.');
      }
      const start = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
      const data = zip.subarray(start, start + compressed);
      if (method === 0) {
        return Buffer.from(data);
      }
      if (method === 8) {
        return zlib.inflateRawSync(data);
      }
      throw new Error(`Unsupported zip compression method ${method}.`);
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

export interface VsixIdentity {
  name: string;
  publisher: string;
  version: string;
}

export function readVsixIdentity(vsix: Buffer): VsixIdentity {
  const manifest = readZipEntry(vsix, 'extension/package.json');
  if (!manifest) {
    throw new Error('The download is not a VS Code extension package.');
  }
  const json = JSON.parse(manifest.toString('utf8')) as Partial<VsixIdentity>;
  return { name: String(json.name ?? ''), publisher: String(json.publisher ?? ''), version: String(json.version ?? '') };
}

// ---------------------------------------------------------------------------
// Release discovery and download
// ---------------------------------------------------------------------------

export interface UpdateSource {
  /** "https://github.com" (a local test server in tests). */
  baseUrl: string;
  /** "owner/name" */
  repo: string;
}

export const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export interface LatestRelease {
  tag: string;
  version: string;
}

/** Newest release tag, or null when the repository has no releases (or does not exist). */
export async function findLatestRelease(client: HttpClient, source: UpdateSource): Promise<LatestRelease | null> {
  if (!REPO_PATTERN.test(source.repo)) {
    throw new Error(`"${source.repo}" is not a GitHub repository (expected owner/name).`);
  }
  const res = await client.get(`${source.baseUrl}/${source.repo}/releases/latest`, { followRedirects: false, maxBytes: 1024 * 1024 });
  const location = Array.isArray(res.headers.location) ? res.headers.location[0] : res.headers.location;
  if (![301, 302, 303, 307, 308].includes(res.status) || !location) {
    return null;
  }
  const m = /\/releases\/tag\/([^/?#]+)/.exec(decodeURIComponent(location));
  if (!m || !parseVersion(m[1])) {
    return null;
  }
  return { tag: m[1], version: m[1].replace(/^v/, '') };
}

export function assetFileName(packageName: string, version: string): string {
  return `${packageName}-${version}.vsix`;
}

export interface DownloadedUpdate {
  path: string;
  version: string;
  sha256: string;
  checksumVerified: boolean;
}

export async function downloadUpdate(
  client: HttpClient,
  source: UpdateSource,
  release: LatestRelease,
  identity: { name: string; publisher: string },
  destDir: string
): Promise<DownloadedUpdate> {
  const file = assetFileName(identity.name, release.version);
  const base = `${source.baseUrl}/${source.repo}/releases/download/${encodeURIComponent(release.tag)}`;
  const asset = await client.get(`${base}/${file}`);
  if (asset.status !== 200) {
    throw new Error(`Release ${release.tag} has no ${file} (HTTP ${asset.status}).`);
  }
  const sha256 = crypto.createHash('sha256').update(asset.body).digest('hex');

  let checksumVerified = false;
  try {
    const sum = await client.get(`${base}/${file}.sha256`, { maxBytes: 4096 });
    if (sum.status === 200) {
      const expected = /\b([a-f0-9]{64})\b/i.exec(sum.body.toString('utf8'))?.[1]?.toLowerCase();
      if (expected && expected !== sha256) {
        throw new Error('The download does not match its published SHA-256 checksum.');
      }
      checksumVerified = Boolean(expected);
    }
  } catch (err) {
    if (err instanceof Error && /checksum/.test(err.message)) {
      throw err;
    }
    // a missing or unreachable checksum file is not fatal; the identity check below still applies
  }

  const found = readVsixIdentity(asset.body);
  if (found.name !== identity.name || found.publisher !== identity.publisher) {
    throw new Error(`The download is "${found.publisher}.${found.name}", not this extension.`);
  }
  if (found.version !== release.version) {
    throw new Error(`The download is version ${found.version}, but the release is ${release.version}.`);
  }

  await fs.promises.mkdir(destDir, { recursive: true });
  const target = path.join(destDir, file);
  const tmp = `${target}.part`;
  await fs.promises.writeFile(tmp, asset.body);
  await fs.promises.rename(tmp, target);
  return { path: target, version: found.version, sha256, checksumVerified };
}

export type UpdateCheck =
  | { state: 'none' }
  | { state: 'current'; latest: LatestRelease }
  | { state: 'available'; latest: LatestRelease };

export async function checkForUpdate(client: HttpClient, source: UpdateSource, currentVersion: string): Promise<UpdateCheck> {
  const latest = await findLatestRelease(client, source);
  if (!latest) {
    return { state: 'none' };
  }
  return isNewer(latest.version, currentVersion) ? { state: 'available', latest } : { state: 'current', latest };
}
