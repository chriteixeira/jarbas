import { describe, expect, it } from "vitest";
import { cleanText, cleanTitle, echoesFirstPrompt, isoFromMilliseconds } from "./title.js";

describe("cleanTitle", () => {
  it("cleans a title and keeps one that differs from the prompt", () => {
    expect(cleanTitle("  Auth\u001b[31m refactor\u0007 ", "Fix the login bug")).toBe("Auth refactor");
  });

  it("drops a title that is empty after cleaning, or missing", () => {
    expect(cleanTitle(" \u200b\u0007 ", "prompt")).toBeUndefined();
    expect(cleanTitle(undefined, "prompt")).toBeUndefined();
  });

  it("drops a title that echoes the prompt, in either direction, ignoring case and a trailing ellipsis", () => {
    expect(cleanTitle("Fix the login bug", "fix THE login   bug")).toBeUndefined();
    expect(cleanTitle("Fix the login...", "Fix the login bug in the callback")).toBeUndefined();
    expect(cleanTitle("Fix the login bug in the callback", "Fix the login")).toBeUndefined();
  });

  it("keeps the title when there is no prompt to compare with", () => {
    expect(cleanTitle("Auth refactor", undefined)).toBe("Auth refactor");
    expect(cleanTitle("Auth refactor", "")).toBe("Auth refactor");
  });
});

describe("echoesFirstPrompt", () => {
  const PROMPT = "Fix the login bug in auth.ts, the password reset link returns a 500 for expired tokens";

  it("is false when either side is empty", () => {
    expect(echoesFirstPrompt("", "x")).toBe(false);
    expect(echoesFirstPrompt("x", undefined)).toBe(false);
  });

  it("catches a title equal to the prompt and the prompt with a fork suffix", () => {
    expect(echoesFirstPrompt(PROMPT, PROMPT)).toBe(true);
    expect(echoesFirstPrompt(`${PROMPT} (fork)`, PROMPT)).toBe(true);
  });

  it("catches repeated fork suffixes, in any case", () => {
    expect(echoesFirstPrompt(`${PROMPT} (fork) (FORK)(fork)`, PROMPT)).toBe(true);
  });

  it("catches a prompt cut with an ellipsis before the fork suffix", () => {
    expect(echoesFirstPrompt("Fix the login bug in auth.ts, the password… (fork)", PROMPT)).toBe(true);
    expect(echoesFirstPrompt("Fix the login bug in auth.ts, the password... (fork)", PROMPT)).toBe(true);
  });

  it("catches a leading slash command in front of the prompt", () => {
    expect(echoesFirstPrompt(`/fix ${PROMPT} (fork)`, PROMPT)).toBe(true);
    expect(echoesFirstPrompt(`/review-pr   ${PROMPT}`, PROMPT)).toBe(true);
  });

  it("catches a title equal to a slash-command prompt, with or without a fork suffix", () => {
    expect(echoesFirstPrompt("/fix the bug", "/fix the bug")).toBe(true);
    expect(echoesFirstPrompt("/review-pr 123 please", "/review-pr 123 please")).toBe(true);
    expect(echoesFirstPrompt("/fix the bug (fork)", "/fix the bug")).toBe(true);
    expect(echoesFirstPrompt("/fix the bug (fork) (fork)", "/fix the bug")).toBe(true);
    expect(echoesFirstPrompt("the bug", "/fix the bug")).toBe(true);
    expect(cleanTitle("/review-pr 123 please", "/review-pr 123 please")).toBeUndefined();
  });

  it("still drops everything the plain equal-or-prefix rule dropped before the stripping existed", () => {
    const plain = (title: string, prompt: string): boolean => {
      const norm = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase().replace(/(?:\.{3}|…)$/, "").trim();
      const [t, p] = [norm(title), norm(prompt)];
      return t !== "" && p !== "" && (p.startsWith(t) || t.startsWith(p));
    };
    const pairs: [string, string][] = [
      ["fix the bug (fork)", "fix the bug (fork) and more"], ["x (fork)", "x (fork)"], ["/fix", "/fix the bug"], ["/fix the", "/fix the bug"],
      ["fix", "fix the bug"], ["/fix the bug and more", "/fix the bug"], ["(fork) notes", "(fork) notes on it"], ["Ab...", "abc def"],
    ];
    for (const [title, prompt] of pairs) {
      expect(plain(title, prompt), `${title} / ${prompt}`).toBe(true);
      expect(echoesFirstPrompt(title, prompt), `${title} / ${prompt}`).toBe(true);
    }
  });

  it("catches a title that shares a run of 20 or more characters with the prompt", () => {
    expect(echoesFirstPrompt("Auth: the password reset link returns a 500", PROMPT)).toBe(true);
    expect(echoesFirstPrompt("Notes on: Fix the login bug in auth.ts (cleanup)", PROMPT)).toBe(true);
  });

  it("keeps a title that shares only a short phrase with the prompt", () => {
    expect(echoesFirstPrompt("Auth refactor, fix login", PROMPT)).toBe(false);
    expect(echoesFirstPrompt("Password reset", PROMPT)).toBe(false);
    // 19 shared characters: "fix the login bug i" then a different character.
    expect(echoesFirstPrompt("Fix the login bug i18n", PROMPT)).toBe(false);
  });

  it("keeps a title when there is no first prompt, and one that matches only a later prompt", () => {
    expect(echoesFirstPrompt(`${PROMPT} (fork)`, undefined)).toBe(false);
    expect(echoesFirstPrompt("Now add rate limiting to the reset endpoint", PROMPT)).toBe(false);
  });

  it("does not drop a title that is only a fork suffix or a slash command", () => {
    expect(echoesFirstPrompt("(fork)", PROMPT)).toBe(false);
    expect(echoesFirstPrompt("/fix", PROMPT)).toBe(false);
  });

  it("stays fast and correct for a very long prompt", () => {
    const long = `${PROMPT} ${"lorem ipsum dolor sit amet ".repeat(40_000)}`;
    const started = Date.now();
    expect(echoesFirstPrompt(`${PROMPT} (fork)`, long)).toBe(true);
    expect(echoesFirstPrompt("Something entirely different here", long)).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("compares only the first 2000 characters of the prompt", () => {
    const tail = "unique tail sentence appears only far into the prompt";
    expect(echoesFirstPrompt(tail, `${"x ".repeat(1500)}${tail}`)).toBe(false);
  });
});

describe("cleanTitle with provider shapes", () => {
  it("drops fork and slash-command shaped echoes and keeps a normal title", () => {
    const prompt = "Fix the login bug in auth.ts, the password reset link returns a 500";
    expect(cleanTitle(`/fix ${prompt} (fork)`, prompt)).toBeUndefined();
    expect(cleanTitle("Login bug (fork)", prompt)).toBe("Login bug (fork)");
  });
});

describe("isoFromMilliseconds", () => {
  it("converts, and rejects what the catalog would reject", () => {
    expect(isoFromMilliseconds(Date.parse("2026-11-17T10:00:00.000Z"))).toBe("2026-11-17T10:00:00.000Z");
    for (const bad of [undefined, NaN, Infinity, 8.64e15, -8.64e15]) expect(isoFromMilliseconds(bad)).toBeUndefined();
  });
});

describe("cleanText", () => {
  it("caps at 200 units by default and at the given maximum", () => {
    expect(cleanText("a".repeat(250))).toHaveLength(200);
    expect(cleanText("abcdef", 3)).toBe("abc");
  });

  it("removes control sequences and characters, collapses whitespace, and trims", () => {
    expect(cleanText("\u001b[31mred\u001b[0m\u0007 \n\n text‮​")).toBe("red text");
    expect(cleanText("line1 line2\r\nline3")).toBe("line1 line2 line3");
  });

  it("caps at 200 units without splitting a surrogate pair", () => {
    expect(cleanText("a".repeat(250))).toHaveLength(200);
    const capped = cleanText("a".repeat(199) + "\u{1F600}");
    expect(capped).toBe("a".repeat(199));
    expect(cleanText("\u{1F600}".repeat(150))).toBe("\u{1F600}".repeat(100));
  });

  it("returns an empty string when nothing visible is left", () => {
    expect(cleanText(" ​\n\t ")).toBe("");
  });
});
