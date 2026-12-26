/**
 * Reading and writing source files without changing their encoding. Handles
 * UTF-8 (with or without BOM), UTF-16 with BOM, and legacy single-byte files
 * (Windows-1252 and friends), which are round-tripped byte for byte through
 * latin1 so non-ASCII comments are never corrupted.
 */

export type Encoding = 'utf8' | 'utf16le' | 'utf16be' | 'latin1';

export type Decoded = { text: string; encoding: Encoding } | { skip: 'binary' };

const utf8Strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function decodeBuffer(buf: Buffer): Decoded {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.length % 2 === 0 ? { text: buf.toString('utf16le'), encoding: 'utf16le' } : { skip: 'binary' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    if (buf.length % 2 !== 0) {
      return { skip: 'binary' };
    }
    return { text: Buffer.from(buf).swap16().toString('utf16le'), encoding: 'utf16be' };
  }
  if (buf.includes(0)) {
    return { skip: 'binary' };
  }
  try {
    return { text: utf8Strict.decode(buf), encoding: 'utf8' };
  } catch {
    return { text: buf.toString('latin1'), encoding: 'latin1' };
  }
}

export function encodeText(text: string, encoding: Encoding): Buffer {
  switch (encoding) {
    case 'utf16le':
      return Buffer.from(text, 'utf16le');
    case 'utf16be':
      return Buffer.from(text, 'utf16le').swap16();
    case 'latin1':
      return Buffer.from(text, 'latin1');
    default:
      return Buffer.from(text, 'utf8');
  }
}

/** Characters a single-byte encoding cannot hold are replaced so the file stays byte-exact elsewhere. */
export function fitToEncoding(text: string, encoding: Encoding): string {
  return encoding === 'latin1' ? text.replace(/[^\u0000-\u00ff]/g, '?') : text;
}
