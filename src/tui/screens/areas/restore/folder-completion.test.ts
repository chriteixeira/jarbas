import { describe, expect, it } from "vitest";
import { completedFolder, completionPlace } from "./folder-completion.js";

const HOME = "/home/me";

describe("completionPlace", () => {
  it.each([
    ["an absolute folder being typed", "/Users/x/Pro", { parent: "/Users/x", part: "Pro" }],
    ["a folder typed from home", "~/Pro", { parent: HOME, part: "Pro" }],
    ["a folder that ends with its slash", "/Users/x/", { parent: "/Users/x", part: "" }],
    ["the root", "/", { parent: "/", part: "" }],
    ["a name with no slash", "Projects", undefined],
    ["home alone", "~", undefined],
    ["a relative folder", "work/Pro", undefined],
    ["nothing", "", undefined],
  ])("reads %s", (_name, value, place) => {
    expect(completionPlace(value, HOME)).toEqual(place);
  });
});

describe("completedFolder", () => {
  const names = ["Projects", "Pictures", "personal", "Public", ".config", ".cache", "work"];

  it("completes the one folder that starts with the typed part, whole and with a slash, and keeps what was typed (`~/` too)", () => {
    expect(completedFolder("~/wo", "wo", names)).toBe("~/work/");
    expect(completedFolder("/Users/x/Pro", "Pro", names)).toBe("/Users/x/Projects/");
  });

  it("completes up to the start several folders share, and adds nothing when they share no more than what was typed", () => {
    expect(completedFolder("~/Pu", "Pu", ["Public", "Published"])).toBe("~/Publi");
    expect(completedFolder("~/P", "P", names)).toBe("~/P");
    expect(completedFolder("~/", "", names)).toBe("~/");
  });

  it("counts hidden folders only when the typed part starts with a dot, and adds nothing when no folder matches", () => {
    expect(completedFolder("~/.co", ".co", names)).toBe("~/.config/");
    expect(completedFolder("~/.c", ".c", names)).toBe("~/.c");
    expect(completedFolder("~/", "", [".config", "work"])).toBe("~/work/");
    expect(completedFolder("~/zz", "zz", names)).toBe("~/zz");
  });
});
