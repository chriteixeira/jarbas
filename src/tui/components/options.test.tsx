import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { OPTION_MARK, Options } from "./options.js";

afterEach(() => { cleanup(); });

const draw = (selected: number, options = [{ id: "yes", label: "Yes" }, { id: "no", label: "Not now" }]): string => render(<Options options={options} selected={selected} />).lastFrame() ?? "";

describe("Options", () => {
  it("marks the selected option with ❯ and keeps every label where it is as the selection moves", () => {
    expect(OPTION_MARK).toBe("❯");
    expect(draw(0)).toBe(" ❯ Yes      Not now");
    expect(draw(1)).toBe("   Yes    ❯ Not now");
    // The labels are at the same columns in both: only the mark moves.
    expect(draw(0).indexOf("Yes")).toBe(draw(1).indexOf("Yes"));
    expect(draw(0).indexOf("Not now")).toBe(draw(1).indexOf("Not now"));
  });

  it("draws any number of options in a row, the selected one marked", () => {
    const three = [{ id: "a", label: "One" }, { id: "b", label: "Two" }, { id: "c", label: "Three" }];
    expect(draw(0, three)).toBe(" ❯ One      Two      Three");
    expect(draw(2, three)).toBe("   One      Two    ❯ Three");
  });

  it("draws one option, and none, without failing", () => {
    expect(draw(0, [{ id: "ok", label: "OK" }])).toBe(" ❯ OK");
    expect(draw(0, [])).toBe("");
  });

  it("marks nothing when the selection is outside the options", () => {
    expect(draw(5)).toBe("   Yes      Not now");
  });
});
