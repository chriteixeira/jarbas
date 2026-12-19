import { describe, expect, it } from "vitest";
import { FolderRewriter, FolderSniffer, MAX_FOLDER_BYTES } from "./folder-field.js";

/** The input cut at `at`, and cut into one-byte segments. */
function splits(text: string): Buffer[][] {
  const bytes = Buffer.from(text);
  const cuts = Array.from({ length: bytes.length + 1 }, (_, at) => [bytes.subarray(0, at), bytes.subarray(at)]);
  return [...cuts, [...bytes].map((byte) => Buffer.from([byte]))];
}

function sniff(segments: Buffer[], accept: (folder: string) => boolean = () => true): string | undefined {
  const sniffer = new FolderSniffer("cwd", accept);
  for (const segment of segments) sniffer.push(segment);
  return sniffer.found;
}

function rewrite(segments: Buffer[], from: string, to: string): string {
  const rewriter = new FolderRewriter("cwd", from, to);
  return Buffer.concat([...segments.flatMap((segment) => rewriter.push(segment)), ...rewriter.end()]).toString("utf8");
}

describe("FolderSniffer", () => {
  it("finds the first accepted value at every split point and in one-byte segments, escapes and UTF-8 included", () => {
    const text = `{"type":"x"}\n{"cwd":"/w/skip","a":1}\n{"x":"\\"cwd\\":\\"/w/app\\""}\n{"cwd":"/w/caf\u00e9 \\"q\\" \\\\b"}\n`;
    for (const segments of splits(text)) expect(sniff(segments, (folder) => folder !== "/w/skip")).toBe("/w/caf\u00e9 \"q\" \\b");
  });

  it("stops at the first accepted value", () => {
    expect(sniff([Buffer.from(`{"cwd":"/a"}{"cwd":"/b"}`)])).toBe("/a");
  });

  it("passes over a value longer than the cap, and an invalid one, and finds the next", () => {
    const long = `{"cwd":"/${"a".repeat(MAX_FOLDER_BYTES)}"}`;
    expect(sniff([Buffer.from(`${long}{"cwd":"\\x"}{"cwd":"/ok"}`)])).toBe("/ok");
    expect(sniff([Buffer.from(`{"cwd":"/${"a".repeat(MAX_FOLDER_BYTES - 2)}"}`)])).toHaveLength(MAX_FOLDER_BYTES - 1);
    expect(sniff([Buffer.from(long)])).toBeUndefined();
  });

  it("finds nothing in an escaped field inside a string value or with a space after the colon", () => {
    expect(sniff([Buffer.from(`{"m":"\\"cwd\\":\\"/w/app\\""}{"cwd": "/w/app"}`)])).toBeUndefined();
  });
});

describe("FolderRewriter", () => {
  const before = [
    `{"cwd":"/w/app","t":1}`,
    `{"cwd":"/w/app/sub/x"}`,
    `{"cwd":"/w/application"}`,
    `{"cwd":"/w/ap"}`,
    `{"m":"\\"cwd\\":\\"/w/app\\""}`,
    `{"cwd":"/other/w/app"}`,
    `{"cwd":"/w/app`,
  ].join("\n");
  const after = [
    `{"cwd":"/new/place","t":1}`,
    `{"cwd":"/new/place/sub/x"}`,
    `{"cwd":"/w/application"}`,
    `{"cwd":"/w/ap"}`,
    `{"m":"\\"cwd\\":\\"/w/app\\""}`,
    `{"cwd":"/other/w/app"}`,
    `{"cwd":"/w/app`,
  ].join("\n");

  it("moves the exact folder and folders below it, and leaves every other byte alone, at every split point and in one-byte segments", () => {
    for (const segments of splits(before)) expect(rewrite(segments, "/w/app", "/new/place")).toBe(after);
  });

  it("matches the JSON form of the folder: a quote or backslash in it is escaped", () => {
    const from = "/w/a\"b\\c";
    const encoded = JSON.stringify(from).slice(1, -1);
    expect(rewrite([Buffer.from(`{"cwd":"${encoded}"}{"cwd":"${encoded}/d"}`)], from, "/n")).toBe(`{"cwd":"/n"}{"cwd":"/n/d"}`);
  });

  it("changes nothing when the folder field never names the folder", () => {
    const text = `{"type":"user","content":"/w/app"}\n`.repeat(50);
    expect(rewrite([Buffer.from(text)], "/w/app", "/n")).toBe(text);
  });
});
