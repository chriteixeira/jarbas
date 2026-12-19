import { describe, expect, it } from "vitest";
import { appendTyped, deleteLast, editTyped, fieldText } from "./typed-text.js";

describe("appendTyped", () => {
  it("appends typed text", () => {
    expect(appendTyped("lo", "g")).toBe("log");
    expect(appendTyped("", "pasted text")).toBe("pasted text");
  });

  it("drops control characters and keeps the visible rest", () => {
    expect(appendTyped("a", "\u001B[200~b\tc\r")).toBe("a[200~bc");
    expect(appendTyped("a", "\u0003")).toBe("a");
  });
});

describe("deleteLast", () => {
  it("removes the last character", () => {
    expect(deleteLast("login")).toBe("logi");
  });

  it("removes a whole astral character, not half of it", () => {
    expect(deleteLast("a🚀")).toBe("a");
  });

  it("leaves an empty query empty", () => {
    expect(deleteLast("")).toBe("");
  });
});

describe("editTyped", () => {
  const plain = { backspace: false, delete: false, ctrl: false, meta: false };

  it("types a key and a paste of several characters, and removes the last character with Backspace or Delete", () => {
    expect(editTyped("~/ba", "k", plain)).toBe("~/bak");
    expect(editTyped("", "/data/backup.jbk", plain)).toBe("/data/backup.jbk");
    expect(editTyped("abc", "", { ...plain, backspace: true })).toBe("ab");
    expect(editTyped("abc", "", { ...plain, delete: true })).toBe("ab");
  });

  it("ignores Ctrl and Alt combinations and drops control characters from a paste", () => {
    expect(editTyped("abc", "u", { ...plain, ctrl: true })).toBe("abc");
    expect(editTyped("abc", "b", { ...plain, meta: true })).toBe("abc");
    expect(editTyped("a", "b\tc\r\u001B", plain)).toBe("abc");
  });
});

describe("fieldText", () => {
  it("draws the text and the cursor, cut from the start so the end stays", () => {
    expect(fieldText("abc", false, 10)).toBe("abc_");
    expect(fieldText("/a/long/path", false, 6)).toBe("…path_");
    expect(fieldText("", false, 5)).toBe("_");
  });

  it("draws one mark per character for a masked field, never the text, and counts an astral character as one", () => {
    expect(fieldText("pa55🚀", true, 20)).toBe("*****_");
    expect(fieldText("secret-password", true, 6)).toBe("…****_");
  });

  it("replaces a control character in a plain field", () => {
    expect(fieldText("a\u001Bb", false, 10)).toBe("a�b_");
  });
});
