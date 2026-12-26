import * as assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import * as zlib from 'node:zlib';
import {
  checkForUpdate,
  compareVersions,
  downloadUpdate,
  findLatestRelease,
  isAllowedUrl,
  isNewer,
  NodeHttpClient,
  readVsixIdentity,
  readZipEntry,
} from '../../core/update';

/** Builds a zip archive in memory (deflate or stored) so no zip tool is needed. */
function makeZip(entries: Record<string, Buffer>, deflate: boolean): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name);
    const body = deflate ? zlib.deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBuf.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const vsix = (name: string, publisher: string, version: string, deflate = true): Buffer =>
  makeZip({ 'extension/package.json': Buffer.from(JSON.stringify({ name, publisher, version })), 'extension/out/extension.js': Buffer.from('//') }, deflate);

test('version comparison', () => {
  assert.ok(isNewer('0.3.1', '0.3.0') && isNewer('v1.0.0', '0.9.9') && isNewer('0.10.0', '0.9.0'));
  assert.ok(!isNewer('0.3.0', '0.3.0') && !isNewer('0.2.9', '0.3.0'));
  assert.ok(compareVersions('1.0.0', '1.0.0-beta.1') > 0, 'a release is newer than its pre-release');
  assert.equal(compareVersions('garbage', '1.0.0'), 0);
});

test('zip reader handles stored and deflated entries and rejects garbage', () => {
  for (const deflate of [true, false]) {
    const zip = makeZip({ 'a.txt': Buffer.from('hello'), 'dir/b.txt': Buffer.from('x'.repeat(5000)) }, deflate);
    assert.equal(readZipEntry(zip, 'a.txt')?.toString(), 'hello');
    assert.equal(readZipEntry(zip, 'dir/b.txt')?.length, 5000);
    assert.equal(readZipEntry(zip, 'missing'), null);
  }
  assert.throws(() => readZipEntry(Buffer.from('not a zip at all, definitely not'), 'a'));
  assert.deepEqual(readVsixIdentity(vsix('x', 'p', '1.2.3')), { name: 'x', publisher: 'p', version: '1.2.3' });
});

test('only GitHub hosts over https are allowed (localhost only when explicitly enabled)', () => {
  const ok = (u: string, local = false) => isAllowedUrl(new URL(u), local);
  assert.ok(ok('https://github.com/a/b') && ok('https://objects.githubusercontent.com/x') && ok('https://release-assets.githubusercontent.com/x'));
  assert.ok(!ok('http://github.com/a/b'), 'no plain http');
  assert.ok(!ok('https://github.com.evil.example/a') && !ok('https://evilgithub.com/a') && !ok('https://example.com/a'));
  assert.ok(!ok('http://127.0.0.1:1/a') && ok('http://127.0.0.1:1/a', true));
});

interface FakeRelease {
  tag?: string;
  asset?: Buffer | null;
  checksum?: string | null;
  redirectAsset?: boolean;
}

async function withServer<T>(release: FakeRelease, run: (base: string, requests: string[]) => Promise<T>): Promise<T> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    const url = req.url ?? '';
    requests.push(url);
    const repo = '/Devs-s/Yo-Code';
    if (url === `${repo}/releases/latest`) {
      res.writeHead(302, { Location: release.tag ? `${repo}/releases/tag/${release.tag}` : `${repo}/releases` }).end();
    } else if (release.tag && url === `${repo}/releases/download/${release.tag}/file-header-comments-${release.tag.replace(/^v/, '')}.vsix`) {
      if (release.asset === null) {
        res.writeHead(404).end();
      } else if (release.redirectAsset) {
        res.writeHead(302, { Location: '/cdn/blob' }).end();
      } else {
        res.writeHead(200).end(release.asset);
      }
    } else if (url === '/cdn/blob') {
      res.writeHead(200).end(release.asset);
    } else if (release.tag && url.endsWith('.vsix.sha256')) {
      release.checksum ? res.writeHead(200).end(release.checksum) : res.writeHead(404).end();
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests);
  } finally {
    server.close();
  }
}

const identity = { name: 'file-header-comments', publisher: 'local' };
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

test('finds the latest release, downloads it, verifies it and reports it available', async () => {
  const asset = vsix('file-header-comments', 'local', '9.9.9');
  await withServer({ tag: 'v9.9.9', asset, checksum: `${sha(asset)}  file-header-comments-9.9.9.vsix\n`, redirectAsset: true }, async (base, requests) => {
    const client = new NodeHttpClient(true);
    const source = { baseUrl: base, repo: 'Devs-s/Yo-Code' };
    const check = await checkForUpdate(client, source, '0.3.0');
    assert.equal(check.state, 'available');
    assert.deepEqual((check as { latest: { tag: string } }).latest, { tag: 'v9.9.9', version: '9.9.9' });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yocode-upd-'));
    const got = await downloadUpdate(client, source, { tag: 'v9.9.9', version: '9.9.9' }, identity, dir);
    assert.equal(got.version, '9.9.9');
    assert.ok(got.checksumVerified);
    assert.deepEqual(fs.readFileSync(got.path), asset);
    assert.ok(requests.includes('/cdn/blob'), 'redirects are followed');
    assert.equal((await checkForUpdate(client, source, '9.9.9')).state, 'current');
    assert.equal((await checkForUpdate(client, source, '10.0.0')).state, 'current');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('a repository without releases means "nothing to update", not an error', async () => {
  await withServer({}, async (base) => {
    const client = new NodeHttpClient(true);
    assert.deepEqual(await checkForUpdate(client, { baseUrl: base, repo: 'Devs-s/Yo-Code' }, '0.3.0'), { state: 'none' });
    assert.equal(await findLatestRelease(client, { baseUrl: base, repo: 'Devs-s/Yo-Code' }), null);
  });
  await assert.rejects(findLatestRelease(new NodeHttpClient(true), { baseUrl: 'http://127.0.0.1:1', repo: '../../etc' }), /not a GitHub repository/);
});

test('bad downloads are refused: wrong extension, wrong version, bad checksum, missing asset', async () => {
  const release = { tag: 'v2.0.0', version: '2.0.0' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yocode-upd-'));
  const attempt = (asset: Buffer | null, checksum?: string | null) =>
    withServer({ tag: 'v2.0.0', asset, checksum }, (base) =>
      downloadUpdate(new NodeHttpClient(true), { baseUrl: base, repo: 'Devs-s/Yo-Code' }, release, identity, dir)
    );
  await assert.rejects(attempt(vsix('some-other-extension', 'local', '2.0.0')), /not this extension/);
  await assert.rejects(attempt(vsix('file-header-comments', 'someone-else', '2.0.0')), /not this extension/);
  await assert.rejects(attempt(vsix('file-header-comments', 'local', '1.0.0')), /version 1\.0\.0, but the release is 2\.0\.0/);
  await assert.rejects(attempt(vsix('file-header-comments', 'local', '2.0.0'), `${'0'.repeat(64)}  x\n`), /checksum/);
  await assert.rejects(attempt(null), /no file-header-comments-2\.0\.0\.vsix/);
  await assert.rejects(attempt(Buffer.from('<html>not a vsix</html>')), /zip|package/i);
  const good = vsix('file-header-comments', 'local', '2.0.0');
  const noChecksum = await attempt(good, null);
  assert.equal(noChecksum.checksumVerified, false, 'a missing checksum file is allowed, identity is still verified');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.part')), [], 'no partial files are left behind');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the downloader refuses other hosts and oversized files', async () => {
  const strict = new NodeHttpClient(false);
  await assert.rejects(strict.get('https://example.com/x.vsix'), /not an allowed update host/);
  await assert.rejects(strict.get('http://github.com/x'), /not an allowed update host/);
  await assert.rejects(strict.get('http://127.0.0.1:9/x'), /not an allowed update host/);
  await withServer({ tag: 'v1.0.0', asset: Buffer.alloc(5000, 1) }, async (base) => {
    await assert.rejects(new NodeHttpClient(true).get(`${base}/Devs-s/Yo-Code/releases/download/v1.0.0/file-header-comments-1.0.0.vsix`, { maxBytes: 1000 }), /larger than allowed/);
  });
});
