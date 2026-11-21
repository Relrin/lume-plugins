/**
 * Bytes into text, for what a program writes. A program's output is read as base64,
 * because a read may end in the middle of a character; the decoder here keeps the
 * unfinished end of one read for the next.
 */

const VALUES = new Int16Array(128).fill(-1);
{
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let index = 0; index < alphabet.length; index += 1) VALUES[alphabet.charCodeAt(index)] = index;
}

/** The bytes base64 text stands for. Anything that is not base64 is passed over. */
export function fromBase64(text: string): Uint8Array {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 61) end -= 1;
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let at = 0;
  for (let index = 0; index < end; index += 1) {
    const code = text.charCodeAt(index);
    const value = code < 128 ? (VALUES[code] as number) : -1;
    if (value < 0) continue;
    buffer = ((buffer << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at] = (buffer >> bits) & 0xff;
      at += 1;
    }
  }
  return at === out.length ? out : out.subarray(0, at);
}

/** Turns UTF-8 bytes into text piece by piece, holding back a character cut in two. */
export class Utf8Decoder {
  private held: number[] = [];

  /** The text of `bytes`, after what was held back; an unfinished end is held back. */
  decode(bytes: Uint8Array): string {
    let all: Uint8Array;
    if (this.held.length > 0) {
      all = new Uint8Array(this.held.length + bytes.length);
      all.set(this.held, 0);
      all.set(bytes, this.held.length);
      this.held = [];
    } else {
      all = bytes;
    }
    // How many bytes at the end begin a character that is not all there.
    let cut = all.length;
    for (let back = 1; back <= 3 && back <= all.length; back += 1) {
      const byte = all[all.length - back] as number;
      if ((byte & 0xc0) === 0x80) continue;
      const needs = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
      if (needs > back) cut = all.length - back;
      break;
    }
    for (let index = cut; index < all.length; index += 1) this.held.push(all[index] as number);

    const parts: string[] = [];
    let run: number[] = [];
    const flush = () => {
      if (run.length > 0) {
        parts.push(String.fromCharCode(...run));
        run = [];
      }
    };
    let index = 0;
    while (index < cut) {
      const first = all[index] as number;
      let point: number;
      let length: number;
      if (first < 0x80) {
        point = first;
        length = 1;
      } else if (first >= 0xc2 && first < 0xe0) {
        point = first & 0x1f;
        length = 2;
      } else if (first >= 0xe0 && first < 0xf0) {
        point = first & 0x0f;
        length = 3;
      } else if (first >= 0xf0 && first < 0xf5) {
        point = first & 0x07;
        length = 4;
      } else {
        point = 0xfffd;
        length = 1;
      }
      let good = index + length <= cut;
      for (let more = 1; good && more < length; more += 1) {
        const next = all[index + more] as number;
        if ((next & 0xc0) !== 0x80) good = false;
        else point = (point << 6) | (next & 0x3f);
      }
      if (!good) {
        point = 0xfffd;
        length = 1;
      }
      if (point >= 0x10000) {
        const rest = point - 0x10000;
        run.push(0xd800 + (rest >> 10), 0xdc00 + (rest & 0x3ff));
      } else {
        run.push(point);
      }
      if (run.length >= 4096) flush();
      index += length;
    }
    flush();
    return parts.join("");
  }
}

/** Splits text that comes in pieces into its lines; the unfinished last line waits. */
export class Lines {
  private rest = "";

  push(text: string): string[] {
    const all = this.rest + text;
    const lines = all.split("\n");
    this.rest = lines.pop() ?? "";
    return lines.map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  }
}
