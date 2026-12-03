import { describe, expect, it } from "vitest";
import { render } from "ink-testing-library";
import { HINT_KEY_STYLE, HintLine } from "./hint-line.js";
import { fitHints, hintItems, hintText } from "./hints.js";
import { CYAN, HEADER_STYLE } from "../lib/row.js";

describe("HintLine", () => {
  it("draws the plain text of the items on one line", () => {
    // The test terminal is 100 columns wide, so only the items that fit it are drawn.
    const items = fitHints(hintItems({ active: true, menu: false, searching: false, query: "", showArchived: false, scoped: true }), 100);
    const view = render(<HintLine items={items} />);
    expect(view.lastFrame()).toBe(hintText(items));
    view.unmount();
  });

  it("draws the keys in the same bold cyan as the list header", () => {
    expect(HINT_KEY_STYLE).toEqual({ bold: true, color: CYAN });
    expect(HINT_KEY_STYLE).toEqual(HEADER_STYLE);
  });
});
