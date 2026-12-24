import { describe, expect, it } from "vitest";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { afterAgain, afterCheck, afterCreate, afterPassword, firstStep, stepBack, suggestedFile } from "./create-steps.js";
import type { AgainStep, CreateStep, PasswordStep } from "./create-steps.js";
import { SUMMARY } from "../../../../../test/create-fixtures.js";

const PASSWORD: PasswordStep = { kind: "password", typed: "b.jbk", file: "/work/b.jbk", value: "long enough" };
const AGAIN: AgainStep = { kind: "again", typed: "b.jbk", file: "/work/b.jbk", password: "long enough", value: "long enough" };
const WHERE = { typed: "b.jbk", file: "/work/b.jbk" };

describe("suggestedFile", () => {
  it("names the day in the time zone given, not in UTC, near midnight on both sides", () => {
    const late = new Date(Date.UTC(2026, 11, 24, 23, 30));
    expect(suggestedFile(late, "UTC")).toBe("~/jarbas-backup-2026-12-24.jbk");
    expect(suggestedFile(late, "America/Sao_Paulo")).toBe("~/jarbas-backup-2026-12-24.jbk");
    expect(suggestedFile(late, "Asia/Tokyo")).toBe("~/jarbas-backup-2026-12-25.jbk");
    expect(suggestedFile(new Date(Date.UTC(2027, 0, 1, 1)), "America/Sao_Paulo")).toBe("~/jarbas-backup-2026-12-31.jbk");
    expect(firstStep(late, "UTC")).toEqual({ kind: "file", value: "~/jarbas-backup-2026-12-24.jbk" });
  });
});

describe("the steps of the Create page", () => {
  it("goes to the password after the checks, or stays on the file with the CLI's text, the line as typed", () => {
    expect(afterCheck({ kind: "file", value: "b.jbk" }, "/work/b.jbk", undefined)).toEqual({ kind: "password", typed: "b.jbk", file: "/work/b.jbk", value: "" });
    expect(afterCheck({ kind: "file", value: "b.jbk" }, "/work/b.jbk", { code: "inside-source" })).toEqual({ kind: "file", value: "b.jbk", notice: BACKUP_TEXTS.create["inside-source"] });
  });

  it("refuses a short password, counting characters, and keeps a long enough one for the second step", () => {
    expect(afterPassword({ ...PASSWORD, value: "1234567" })).toEqual({ ...PASSWORD, value: "1234567", notice: BACKUP_TEXTS.tooShort });
    expect(afterPassword({ ...PASSWORD, value: "ééééééé" }).kind).toBe("password");
    expect(afterPassword({ ...PASSWORD, value: "12345678" })).toEqual({ kind: "again", ...WHERE, password: "12345678", value: "" });
  });

  it("asks the question when the two passwords match, else goes back to an empty first password with the CLI's text", () => {
    expect(afterAgain(AGAIN)).toEqual({ kind: "confirm", ...WHERE, password: "long enough" });
    expect(afterAgain({ ...AGAIN, value: "long enough " })).toEqual({ kind: "password", ...WHERE, value: "", notice: BACKUP_TEXTS.mismatch });
  });

  it("ends on what the backup holds, or on the CLI's text of the failure, with the system code where it has one", () => {
    const writing = { kind: "writing" as const, ...WHERE };
    expect(afterCreate(writing, { ok: true, summary: SUMMARY })).toEqual({ kind: "done", ...WHERE, summary: SUMMARY, top: 0 });
    expect(afterCreate(writing, { ok: false, failure: { code: "write-failed", errno: "EROFS" } })).toEqual({
      kind: "failed", ...WHERE, failure: "Could not write the backup file (EROFS). No backup was written.",
    });
    expect(afterCreate(writing, { ok: false, failure: { code: "interrupted" } })).toEqual({ kind: "failed", ...WHERE, failure: BACKUP_TEXTS.create.interrupted });
  });

  it("goes back one step on Escape, leaves the page from the file and from a written backup, and never keeps a password on the way back to the file", () => {
    const steps: [CreateStep, CreateStep | undefined][] = [
      [{ kind: "file", value: "b.jbk" }, undefined],
      [PASSWORD, { kind: "file", value: "b.jbk" }],
      [AGAIN, { kind: "password", ...WHERE, value: "" }],
      [{ kind: "confirm", ...WHERE, password: "long enough" }, { kind: "again", ...WHERE, password: "long enough", value: "" }],
      [{ kind: "writing", ...WHERE }, { kind: "file", value: "b.jbk" }],
      [{ kind: "done", ...WHERE, summary: SUMMARY, top: 0 }, undefined],
      [{ kind: "failed", ...WHERE, failure: "x" }, { kind: "file", value: "b.jbk" }],
    ];
    for (const [step, back] of steps) expect(stepBack(step), step.kind).toEqual(back);
  });
});
