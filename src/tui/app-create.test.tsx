import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { App } from "./app.js";
import { CTRL_C, ESCAPE, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, cleanupUntilExit, press, renderUntilExit, settleLoop } from "../../test/tui-fixtures.js";
import { NO_TERMINALS } from "../../test/terminal-fixtures.js";
import { drawApp, onHome } from "../../test/home-app-fixtures.js";
import { SECRET } from "../../test/restore-fixtures.js";
import { SUGGESTED, SUMMARY, enterCreate, fakeCreate, onCreateRow, openQuestion, secretShown } from "../../test/create-fixtures.js";
import { CREATE_TEXTS } from "./screens/areas/create/create-texts.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** The line of Settings' focused row, with the panel's border (or the page's indent) taken off. */
const focus = (view: { lines: () => string[] }): string => view.lines().find((line) => /^(?:│ | )❯ /.test(line)) ?? "";

/** The whole app on Home over `fake`, then through Settings' Create row onto the Create page, ready for keys. */
async function drawCreatePage(fake = fakeCreate()) {
  const view = drawApp({ backupCreate: fake.backupCreate });
  await view.homeLive();
  await enterCreate(view, view.tree);
  return { ...view, ...fake, settle: (): void => { view.rerender(view.tree); } };
}

describe("App, the Create page reached from Settings", () => {
  it("opens from Settings' Create row on a name for today, Escape on its first step goes back to Settings on that row, and Escape there goes Home", async () => {
    const view = await drawCreatePage();
    expect(view.frame()).toContain(`${SUGGESTED}_`);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onCreateRow(view)).toBe(true); });
    view.rerender(view.tree);
    await press(view.stdin, "k"); // Positive marker: Settings takes keys, so the Escape that left the page did not also leave Settings.
    await vi.waitFor(() => { expect(focus(view)).toContain("Check for updates"); });
    expect(onHome(view)).toBe(false);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    expect(view.check).not.toHaveBeenCalled();
    expect(view.create).not.toHaveBeenCalled();
  });

  it("checks and writes with the injected operations, the shell's Escape stops the write, and the password is in no frame", async () => {
    const view = await drawCreatePage();
    await openQuestion(view);
    expect(view.check).toHaveBeenCalledWith("/home/me/jarbas-backup-2026-12-24.jbk");
    await press(view.stdin, "y");
    await vi.waitFor(() => { expect(view.writes).toHaveLength(1); });
    expect(view.create).toHaveBeenCalledWith("/home/me/jarbas-backup-2026-12-24.jbk", SECRET, expect.any(AbortSignal));
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain("Stopped. No backup was written."); });
    expect(view.writes[0]?.signal.aborted).toBe(true);
    expect(onCreateRow(view)).toBe(false); // The Escape stopped the write; it did not go back.
    expect(secretShown(view)).toBe(false);
  });

  it("goes back to Settings on the Create row on Escape from a written backup", async () => {
    const view = await drawCreatePage();
    await openQuestion(view);
    await press(view.stdin, "y");
    await vi.waitFor(() => { expect(view.writes).toHaveLength(1); });
    view.writes[0]?.answer({ ok: true, summary: SUMMARY });
    await vi.waitFor(() => { expect(view.frame()).toContain(CREATE_TEXTS.holds); });
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onCreateRow(view)).toBe(true); });
    expect(secretShown(view)).toBe(false);
  });

});

describe("App, quit during the write of a backup", () => {
  it("aborts the write on Ctrl+C and exits only once it has ended (its partial file removed)", async () => {
    const fake = fakeCreate({ holdOnAbort: true });
    const tree = (
      <App
        {...SAVED_SETUP} entries={[]} notices={[]} reload={async () => ({ entries: [], notices: [] })} open={async () => ""} prepare={async () => ({ refusal: "x" })}
        terminals={NO_TERMINALS} {...NO_PROBES} backupCreate={fake.backupCreate}
        height={24} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE} quitWaitMs={5000}
      />
    );
    const view = renderUntilExit(tree);
    await enterCreate(view, tree);
    await openQuestion({ ...view, settle: (): void => { view.rerender(tree); } });
    await press(view.stdin, "y");
    await vi.waitFor(() => { expect(fake.writes).toHaveLength(1); });
    const events: string[] = [];
    void view.waitUntilExit().then(() => { events.push("exited"); });
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(fake.writes[0]?.signal.aborted).toBe(true); });
    await settleLoop();
    expect(events).toEqual([]); // Positive marker below: it exits once the write ends.
    events.push("write ended");
    fake.writes[0]?.answer({ ok: false, failure: { code: "interrupted" } });
    await vi.waitFor(() => { expect(events).toEqual(["write ended", "exited"]); });
    expect(view.frames.some((frame) => frame.includes(SECRET))).toBe(false);
  });
});
