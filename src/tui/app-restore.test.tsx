import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { App } from "./app.js";
import { CTRL_C, ENTER, ESCAPE, FIRST_START, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, cleanupUntilExit, enterArea, press, pressUntil, renderUntilExit, settleLoop } from "../../test/tui-fixtures.js";
import { NO_TERMINALS } from "../../test/terminal-fixtures.js";
import { drawApp, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { APP, SECRET, TWO, asking, fakeBackup, restored, scanWith, secretShown, summaryOf, typeFile } from "../../test/restore-fixtures.js";
import { BACKUP_TEXTS } from "../backup/texts.js";
import { RESTORE_TEXTS } from "./screens/areas/restore/restore-texts.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** The Restore page is the screen: its file step is drawn. */
const onRestore = (view: { frame: () => string }): boolean => view.frame().includes(RESTORE_TEXTS.askFile);

/** The whole app on Home over `fake`, then the real `5` into the Restore area, ready for keys. */
async function drawRestoreArea(fake = fakeBackup({ existing: ["/work/app"] })) {
  const view = drawApp({ backup: fake.backup });
  await view.homeLive();
  await enterArea(view, view.tree, "5");
  await vi.waitFor(() => { expect(onRestore(view)).toBe(true); });
  return { ...view, ...fake, settle: (): void => { view.rerender(view.tree); } };
}

describe("App, the Restore area", () => {
  it("opens on 5 from Home, and Escape on the first step goes Home", async () => {
    const view = await drawRestoreArea();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    expect(view.scan).not.toHaveBeenCalled();
  });

  it("reads and lists with the injected scan and folder check, the shell's Escape cancels a read, and the password is in no frame", async () => {
    const view = await drawRestoreArea();
    await typeFile(view);
    await press(view.stdin, SECRET, ENTER);
    await vi.waitFor(() => { expect(view.scans).toHaveLength(1); });
    expect(view.scan).toHaveBeenCalledWith("/work/b.jbk", SECRET, expect.any(AbortSignal));
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain(BACKUP_TEXTS.scanStopped); });
    expect(view.scans[0]?.signal.aborted).toBe(true);
    expect(onHome(view)).toBe(false); // The Escape cancelled the read; it did not go back.
    view.settle();
    await scanWith(view, { ok: true, scan: TWO });
    await vi.waitFor(() => { expect(asking(view)).toBe(true); });
    expect(view.folderExists.mock.calls).toEqual([["/work/app"], ["/old/place"]]);
    expect(secretShown(view)).toBe(false);
  });

  it("looks for the folders with the injected search only after Yes, and the shell's Escape cancels it", async () => {
    const view = await drawRestoreArea();
    await typeFile(view);
    await scanWith(view, { ok: true, scan: TWO });
    await vi.waitFor(() => { expect(asking(view)).toBe(true); });
    expect(view.findFolders).not.toHaveBeenCalled();
    view.settle();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.searches).toHaveLength(1); });
    expect(view.searches[0]?.names).toEqual(["place"]);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    expect(view.searches[0]?.signal.aborted).toBe(true);
    expect(onHome(view)).toBe(false); // The Escape cancelled the search; it did not go back.
  });

  it("forgets the password and the scan when the area is left: it opens again on an empty file step", async () => {
    const view = await drawRestoreArea();
    await typeFile(view);
    await scanWith(view, { ok: true, scan: TWO });
    await vi.waitFor(() => { expect(asking(view)).toBe(true); });
    view.settle();
    await press(view.stdin, "n");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    view.settle();
    for (const step of [RESTORE_TEXTS.askPassword, RESTORE_TEXTS.askFile]) {
      await pressUntil(view.stdin, ESCAPE, () => { expect(view.frame()).toContain(step); });
    }
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    await enterArea(view, view.tree, "5");
    await vi.waitFor(() => { expect(onRestore(view)).toBe(true); });
    expect(view.lines()[2]).toBe("│ _                                                                            │");
    expect(secretShown(view)).toBe(false);
  });

  it("cannot be reached before the first save: 5 on the first-start Setup screen does nothing, and no backup operation runs", async () => {
    const fake = fakeBackup();
    const view = drawApp({ ...FIRST_START, backup: fake.backup });
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await press(view.stdin, "5");
    await setupLive(view); // Positive marker: Setup took the keys after the 5.
    expect(onRestore(view)).toBe(false);
    expect(onSetup(view)).toBe(true);
    expect(fake.scan).not.toHaveBeenCalled();
    expect(fake.restore).not.toHaveBeenCalled();
    expect(fake.folderExists).not.toHaveBeenCalled();
    expect(fake.findFolders).not.toHaveBeenCalled();
    expect(fake.listFolders).not.toHaveBeenCalled();
  });
});

describe("App, quit during a restore", () => {
  it("aborts the restore on Ctrl+C and exits only once it has ended (its temporary file removed)", async () => {
    const fake = fakeBackup({ existing: ["/work/app"], holdOnAbort: true });
    const tree = (
      <App
        {...SAVED_SETUP} entries={[]} notices={[]} reload={async () => ({ entries: [], notices: [] })} open={async () => ""} prepare={async () => ({ refusal: "x" })}
        terminals={NO_TERMINALS} {...NO_PROBES} backup={fake.backup}
        height={24} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE} quitWaitMs={5000}
      />
    );
    const view = renderUntilExit(tree);
    await enterArea(view, tree, "5");
    await vi.waitFor(() => { expect(onRestore(view)).toBe(true); });
    const drawn = { ...view, scans: fake.scans, settle: (): void => { view.rerender(tree); } };
    await typeFile(drawn);
    await scanWith(drawn, { ok: true, scan: TWO });
    await vi.waitFor(() => { expect(asking(view)).toBe(true); });
    view.rerender(tree);
    await press(view.stdin, "n");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    view.rerender(tree);
    await press(view.stdin, " ", "j", "j", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.confirm.question); });
    view.rerender(tree);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(fake.restores).toHaveLength(1); });
    const events: string[] = [];
    void view.waitUntilExit().then(() => { events.push("exited"); });
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(fake.restores[0]?.signal.aborted).toBe(true); });
    await settleLoop();
    expect(events).toEqual([]); // Positive marker below: it exits once the restore ends.
    events.push("restore ended");
    fake.restores[0]?.answer({ ok: false, failure: { code: "interrupted" }, summary: summaryOf([restored(APP, { files: 1 })]) });
    await vi.waitFor(() => { expect(events).toEqual(["restore ended", "exited"]); });
    expect(view.frames.some((frame) => frame.includes(SECRET))).toBe(false);
  });
});
