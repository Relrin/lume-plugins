import { describe, expect, it } from "vitest";

import { fromBase64, Lines, Utf8Decoder } from "../src/host/bytes.ts";

const bytesOf = (text: string) => new TextEncoder().encode(text);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

describe("bytes from a program", () => {
  it("reads base64 with and without padding", () => {
    for (const text of ["", "a", "ab", "abc", "abcd", "héllo, wörld ✓ 🎉"]) {
      const encoded = base64(bytesOf(text));
      expect(Array.from(fromBase64(encoded))).toEqual(Array.from(bytesOf(text)));
      expect(Array.from(fromBase64(encoded.replace(/=+$/, "")))).toEqual(Array.from(bytesOf(text)));
    }
  });

  it("keeps a character that a read cut in two for the next read", () => {
    const text = "naïve — 日本語 🎉 done";
    const bytes = bytesOf(text);
    for (let cut = 0; cut <= bytes.length; cut += 1) {
      const decoder = new Utf8Decoder();
      const got = decoder.decode(bytes.subarray(0, cut)) + decoder.decode(bytes.subarray(cut));
      expect(got).toBe(text);
    }
  });

  it("gives every byte its own read and still reads the text", () => {
    const text = '{"text":"Québec 🎉"}';
    const decoder = new Utf8Decoder();
    let got = "";
    for (const byte of bytesOf(text)) got += decoder.decode(Uint8Array.of(byte));
    expect(got).toBe(text);
  });

  it("shows bytes that are not text as the replacement character", () => {
    expect(new Utf8Decoder().decode(Uint8Array.of(0x41, 0xff, 0x42))).toBe("A�B");
  });

  it("splits what arrives into lines and waits for the end of the last", () => {
    const lines = new Lines();
    expect(lines.push("one\ntw")).toEqual(["one"]);
    expect(lines.push("o\r\nthree")).toEqual(["two"]);
    expect(lines.push("\n")).toEqual(["three"]);
  });
});
