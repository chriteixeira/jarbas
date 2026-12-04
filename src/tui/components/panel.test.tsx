import { afterEach, describe, expect, it } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import { Panel } from "./panel.js";

afterEach(() => { cleanup(); });

describe("Panel", () => {
  it("draws a rounded box with the title and the right-hand text in its top border, rows + 2 lines tall", () => {
    const view = render(<Panel title="Sessions" right="2/9" width={30} rows={2} framed><Text>one</Text><Text>two</Text></Panel>);
    expect(view.lastFrame()?.split("\n")).toEqual([
      "╭─ Sessions ─────────── 2/9 ─╮",
      "│ one                        │",
      "│ two                        │",
      "╰────────────────────────────╯",
    ]);
  });

  it("draws a plain top border when it has no title, with the right-hand text at its end when it has one", () => {
    const plain = render(<Panel width={20} rows={1} framed><Text>one</Text></Panel>);
    expect(plain.lastFrame()?.split("\n")).toEqual([`╭${"─".repeat(18)}╮`, `│ one${" ".repeat(14)}│`, `╰${"─".repeat(18)}╯`]);
    const counted = render(<Panel width={20} right="2/9" rows={1} framed><Text>one</Text></Panel>);
    expect(counted.lastFrame()?.split("\n")[0]).toBe("╭──────────── 2/9 ─╮");
  });

  it("draws the detail after the title, and cuts it first when the line is narrow", () => {
    const wide = render(<Panel title="Sessions" detail="~/work" right="2/9" width={30} rows={1} framed><Text>one</Text></Panel>);
    expect(wide.lastFrame()?.split("\n")[0]).toBe("╭─ Sessions · ~/work ── 2/9 ─╮");
    const narrow = render(<Panel title="Sessions" detail="~/project/jarbas" right="2/9" width={30} rows={1} framed><Text>one</Text></Panel>);
    expect(narrow.lastFrame()?.split("\n")[0]).toBe("╭─ Sessions · …jarbas ─ 2/9 ─╮");
  });

  it("keeps its height whatever the content", () => {
    const short = render(<Panel title="Details" width={20} rows={3} framed><Text>only</Text></Panel>);
    expect(short.lastFrame()?.split("\n")).toEqual([
      `╭─ Details ${"─".repeat(8)}╮`, `│ only${" ".repeat(13)}│`, `│${" ".repeat(18)}│`, `│${" ".repeat(18)}│`, `╰${"─".repeat(18)}╯`,
    ]);
    const long = render(<Panel title="Details" width={20} rows={1} framed><Text>one</Text><Text>two</Text></Panel>);
    expect(long.lastFrame()?.split("\n")).toHaveLength(3);
  });

  it("cuts a long line at the inside width instead of wrapping it", () => {
    const view = render(<Panel title="Details" width={20} rows={1} framed><Text wrap="truncate">{"x".repeat(40)}</Text></Panel>);
    expect(view.lastFrame()?.split("\n")[1]).toBe(`│ ${"x".repeat(15)}… │`);
  });

  it("draws only the content, full width, when it is not framed", () => {
    const view = render(<Panel title="Sessions" right="1/1" width={20} rows={2} framed={false}><Text>one</Text></Panel>);
    expect(view.lastFrame()?.split("\n")).toEqual(["one", ""]);
  });
});
