import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, press } from "../../../../../test/tui-fixtures.js";
import { SECRET } from "../../../../../test/restore-fixtures.js";
import { SUGGESTED, SUMMARY, acceptFile, drawCreate, openQuestion, secretShown, typeFirst } from "../../../../../test/create-fixtures.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { CREATE_TEXTS } from "./create-texts.js";

afterEach(() => { cleanup(); });

describe("CreateScreen on a narrow terminal", () => {
  it.each([[60], [39], [30]])("cuts every line of every step to %i columns, never wraps, and drops the frame below 40", async (width) => {
    const view = drawCreate({ width });
    const fits = (): void => { for (const line of view.lines()) expect([...line].length, line).toBeLessThanOrEqual(width); };
    const framed = (): boolean => (view.lines()[0] ?? "").startsWith("╭");
    fits();
    expect(framed()).toBe(width >= 40);
    expect(view.frame()).toContain(".jbk_"); // The field is cut from its start, so the end and the cursor stay.
    await acceptFile(view);
    fits();
    await press(view.stdin, "short", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(BACKUP_TEXTS.tooShort.slice(0, width - 2)); });
    fits();
    await press(view.stdin, BACKSPACE.repeat(5));
    await typeFirst(view);
    fits();
    expect(framed()).toBe(width >= 40);
    cleanup();
    const asked = drawCreate({ width });
    await openQuestion(asked);
    for (const line of asked.lines()) expect([...line].length, line).toBeLessThanOrEqual(width);
    await press(asked.stdin, "y");
    await vi.waitFor(() => { expect(asked.writes).toHaveLength(1); });
    asked.writes[0]?.answer({ ok: true, summary: SUMMARY });
    await vi.waitFor(() => { expect(asked.frame()).toContain(CREATE_TEXTS.holds.slice(0, width - 4)); });
    for (const line of asked.lines()) expect([...line].length, line).toBeLessThanOrEqual(width);
    expect((asked.lines()[0] ?? "").startsWith("╭")).toBe(width >= 40);
    expect(asked.frame()).toContain("Backup written: 3.1 MB".slice(0, width - 2));
    expect(secretShown(view) || secretShown(asked)).toBe(false);
    expect(asked.frames.some((frame) => frame.includes(SECRET.slice(0, 6)))).toBe(false);
  });

  it("keeps a refusal on one line within 30 columns, and the file's end in the field", async () => {
    const view = drawCreate({ width: 30, refused: { "/home/me/jarbas-backup-2026-12-24.jbk": { code: "exists" } } });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(BACKUP_TEXTS.create.exists.slice(0, 20)); });
    for (const line of view.lines()) expect([...line].length, line).toBeLessThanOrEqual(30);
    expect(view.frame()).toContain(`${SUGGESTED.slice(-10)}_`);
  });
});
