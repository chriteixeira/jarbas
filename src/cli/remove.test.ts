import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CliHarness, discovered, fakeCodexLister, fakeLister } from "../../test/cli-harness.js";
import { REMOVED } from "./sessions.js";

const ID_1 = "00000000-0000-4000-8000-000000000001";
const ID_2 = "00000000-0000-4000-8000-000000000002";
const ID_3 = "00000000-0000-4000-8000-000000000003";

describe("mirante remove and consent revoke --purge", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => { await harness.teardown(); });

  async function add(provider: string, session: string): Promise<void> {
    await harness.run(["add", "--provider", provider, "--session-id", session, "--project", ".", "--title", `Title ${session}`]);
  }

  async function ids(): Promise<string[]> {
    const catalog = (await harness.readJson(harness.catalogFile)) as { entries: { id: string }[] };
    return catalog.entries.map((entry) => entry.id);
  }

  async function seed(): Promise<void> {
    await add("claude-code", "a");
    await add("codex", "b");
    await add("claude-code", "c");
  }

  describe("remove", () => {
    it("deletes exactly one entry by its Mirante ID and prints one fixed line", async () => {
      await seed();
      expect(await harness.run(["remove", ID_2])).toBe(`${REMOVED}\n`);
      expect(await ids()).toEqual([ID_1, ID_3]);
    });

    it("fails with not found for an unknown ID, like rename, and leaves the catalog unchanged", async () => {
      await seed();
      const before = await fs.readFile(harness.catalogFile, "utf8");
      const unknown = "00000000-0000-4000-8000-0000000000ff";
      await expect(harness.run(["remove", unknown])).rejects.toThrow("Catalog entry not found");
      await expect(harness.run(["rename", unknown, "x"])).rejects.toThrow("Catalog entry not found");
      expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
    });

    it("creates nothing when there is no catalog yet", async () => {
      await expect(harness.run(["remove", ID_1])).rejects.toThrow("Catalog entry not found");
      expect(await harness.exists(harness.catalogFile)).toBe(false);
      expect(await harness.exists(`${harness.catalogFile}.lock`)).toBe(false);
    });

    it("rejects an ID that is not a UUID with one readable line", async () => {
      await expect(harness.run(["remove", "abc"])).rejects.toThrow("<id>: Invalid UUID");
    });

    it("goes through the locked write: a held lock stops it", async () => {
      await seed();
      await fs.writeFile(`${harness.catalogFile}.lock`, JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
      await expect(harness.run(["remove", ID_1])).rejects.toThrow("Catalog is locked");
      expect(await ids()).toEqual([ID_1, ID_2, ID_3]);
    });
  });

  describe("config consent revoke --purge", () => {
    /** Two manual entries (a claude-code one and a codex one), then discovery adds a claude-code and a codex entry. */
    async function seedMixed(): Promise<{ manual: string[]; discovered: string[] }> {
      await add("claude-code", "hand-claude");
      await add("codex", "hand-codex");
      const manual = await ids();
      const claude = fakeLister([discovered("found-claude", { projectPath: harness.project })]);
      const codex = fakeCodexLister([discovered("found-codex", { provider: "codex", projectPath: harness.project })]);
      await harness.run(["sync", "--yes"], { listers: [claude.lister, codex.lister] });
      return { manual, discovered: (await ids()).filter((id) => !manual.includes(id)) };
    }

    it("deletes only the entries discovery added for the named provider, and keeps the manual ones", async () => {
      const { manual, discovered: found } = await seedMixed();
      expect(found).toHaveLength(2);
      expect(await harness.run(["config", "consent", "revoke", "claude-code", "--purge"]))
        .toBe("claude-code consent: declined\nPurged 1 discovered catalog entry.\n");
      const left = await ids();
      expect(left).toHaveLength(3);
      for (const id of manual) expect(left).toContain(id);
      expect(left).toContain(found[1]);
      expect(left).not.toContain(found[0]);
    });

    it("applies to every provider when none is named, and still keeps the manual entries", async () => {
      const { manual } = await seedMixed();
      expect(await harness.run(["config", "consent", "revoke", "--purge"]))
        .toBe("claude-code consent: declined\ncodex consent: declined\nopencode consent: declined\nPurged 2 discovered catalog entries.\n");
      expect(await ids()).toEqual(manual);
    });

    it("prints 0 and keeps everything when only manual entries exist, without creating a catalog when there is none", async () => {
      expect(await harness.run(["config", "consent", "revoke", "codex", "--purge"])).toBe("codex consent: declined\nPurged 0 discovered catalog entries.\n");
      expect(await harness.exists(harness.catalogFile)).toBe(false);
      await add("codex", "only");
      expect(await harness.run(["config", "consent", "revoke", "codex", "--purge"])).toBe("codex consent: declined\nPurged 0 discovered catalog entries.\n");
      expect(await ids()).toEqual([ID_1]);
    });

    it("does not delete anything without --purge, as before", async () => {
      await seedMixed();
      const before = await ids();
      expect(await harness.run(["config", "consent", "revoke", "claude-code"])).toBe("claude-code consent: declined\n");
      expect(await ids()).toEqual(before);
    });

    it("refuses --purge with grant, and changes nothing", async () => {
      await seedMixed();
      const before = await ids();
      await expect(harness.run(["config", "consent", "grant", "codex", "--purge"])).rejects.toThrow("--purge only works with revoke");
      expect(await ids()).toEqual(before);
    });

    it("says plainly that consent was revoked and the entries were kept when the purge fails", async () => {
      await seedMixed();
      const before = await fs.readFile(harness.catalogFile, "utf8");
      await fs.writeFile(`${harness.catalogFile}.lock`, JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
      const error = await harness.run(["config", "consent", "revoke", "claude-code", "--purge"]).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/^Consent was revoked, but the purge failed and the catalog entries were kept: Catalog is locked/);
      expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
      const config = (await harness.readJson(harness.configFile)) as { discovery: { providers: Record<string, { consent: string }> } };
      expect(config.discovery.providers["claude-code"]?.consent).toBe("declined");
    });
  });
});
