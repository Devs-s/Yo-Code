/**
 * Remembers which files were already handled (path, modification time, size)
 * so re-scanning a huge project only has to stat() unchanged files.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export class ScanCache {
  private readonly map = new Map<string, string>();
  private dirty = false;

  constructor(
    private readonly file: string,
    private readonly signature: string
  ) {}

  get size(): number {
    return this.map.size;
  }

  async load(): Promise<void> {
    this.map.clear();
    let text: string;
    try {
      text = await fs.promises.readFile(this.file, 'utf8');
    } catch {
      return;
    }
    const lines = text.split('\n');
    if (lines[0] !== `#sig\t${this.signature}`) {
      return; // settings or version changed: start over
    }
    for (let i = 1; i < lines.length; i++) {
      const tab = lines[i].indexOf('\t');
      if (tab > 0) {
        this.map.set(lines[i].slice(0, tab), lines[i].slice(tab + 1));
      }
    }
  }

  private static stamp(mtimeMs: number, size: number): string {
    return `${Math.floor(mtimeMs)}\t${size}`;
  }

  has(key: string, mtimeMs: number, size: number): boolean {
    return this.map.get(key) === ScanCache.stamp(mtimeMs, size);
  }

  set(key: string, mtimeMs: number, size: number): void {
    this.map.set(key, ScanCache.stamp(mtimeMs, size));
    this.dirty = true;
  }

  delete(key: string): void {
    if (this.map.delete(key)) {
      this.dirty = true;
    }
  }

  async save(): Promise<void> {
    if (!this.dirty) {
      return;
    }
    const out: string[] = [`#sig\t${this.signature}`];
    for (const [key, value] of this.map) {
      out.push(`${key}\t${value}`);
    }
    await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.promises.writeFile(tmp, out.join('\n'), 'utf8');
    await fs.promises.rename(tmp, this.file);
    this.dirty = false;
  }
}
