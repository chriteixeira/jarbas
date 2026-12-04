import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `agent-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import { press, RIGHT_ARROW } from "../../../test/tui-fixtures.js";
import { Card } from "./card.js";
import { ConfirmDialog } from "./confirm-dialog.js";
import { Options } from "./options.js";
import { WORDMARK_COLOR } from "./terminal-art.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
/** The start of the Jarbas green as a true colour foreground, as chalk writes it. */
const GREEN = `${ESC}[38;2;111;168;106m`;
const RED = `${ESC}[31m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
/** What a card line holds between its two side borders: the text, as it is coloured. */
const insideCard = (line: string): string => line.split(`│${ESC}[39m`)[1]?.split(GREEN)[0] ?? "";
const lineWith = (frame: string, text: string): string => frame.split("\n").find((line) => strip(line).includes(text)) ?? "";

const OPTIONS = [{ id: "yes", label: "Yes" }, { id: "no", label: "Not now" }];

function dialog(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  return render(
    <ConfirmDialog
      title="A page" heading="A heading" lines={["An explanation."]} question="Sure?" options={OPTIONS} height={24} width={80} active
      onChoose={vi.fn()} onBack={vi.fn()} {...props}
    />,
  );
}

describe("the Jarbas green", () => {
  it("is the colour of the wordmark", () => {
    expect(WORDMARK_COLOR).toBe("#6FA86A");
    expect(GREEN).toBe(`${ESC}[38;2;${0x6f};${0xa8};${0x6a}m`);
  });
});

describe("Card colours", () => {
  it("draws the border and the heading in the green by default, the heading bold, and the lines in no colour", () => {
    const frame = render(<Card width={20} heading="Heading"><Text>plain</Text></Card>).lastFrame() ?? "";
    const [top, head, body, bottom] = frame.split("\n");
    expect(top).toContain(GREEN);
    expect(bottom).toContain(GREEN);
    expect(head).toContain(`${BOLD}${GREEN}Heading`);
    expect(head?.split("│")[0]).toContain(GREEN); // The side border too.
    expect(strip(body ?? "")).toBe(" │  plain           │");
    expect(insideCard(body ?? "")).toMatch(/^ {2}plain +$/); // Nothing colours the text itself.
  });

  it("takes another colour for the border and the heading, and then draws no green", () => {
    const frame = render(<Card width={20} heading="Heading" color="red"><Text>plain</Text></Card>).lastFrame() ?? "";
    expect(frame).toContain(RED);
    expect(frame).not.toContain(GREEN);
  });

  it("draws the heading in the colour and bold without the border, and draws no border", () => {
    const frame = render(<Card width={20} heading="Heading" framed={false}><Text>plain</Text></Card>).lastFrame() ?? "";
    expect(frame.split("\n")[0]).toBe(` ${BOLD}${GREEN}Heading${ESC}[39m${ESC}[22m`);
    expect(strip(frame)).not.toMatch(/[╭│╰]/);
  });
});

describe("Options colours", () => {
  it("draws the selected option inverse in the green, mark included, and the others dim, so the selection also reads without colour", () => {
    const line = render(<Options options={OPTIONS} selected={0} />).lastFrame() ?? "";
    expect(line).toContain(`${INVERSE}${GREEN}❯ Yes`);
    expect(line).toContain(`${DIM}  Not now`);
    expect(strip(line)).toBe(" ❯ Yes      Not now");
    const moved = render(<Options options={OPTIONS} selected={1} />).lastFrame() ?? "";
    expect(moved).toContain(`${INVERSE}${GREEN}❯ Not now`);
    expect(moved).toContain(`${DIM}  Yes`);
  });
});

describe("ConfirmDialog colours", () => {
  it("draws the heading bold in the green, the explanation and the question in no colour, the title bold, and the notice in red inside the card", () => {
    const frame = dialog({ notice: "It failed." }).lastFrame() ?? "";
    expect(lineWith(frame, "A heading")).toContain(`${BOLD}${GREEN}A heading`);
    expect(insideCard(lineWith(frame, "An explanation."))).toMatch(/^ {2}An explanation\. +$/); // No escape sequence: no colour, no style.
    expect(insideCard(lineWith(frame, "Sure?"))).toMatch(/^ {2}Sure\? +$/);
    expect(lineWith(frame, "A page")).toBe(`${BOLD} A page${ESC}[22m`);
    const notice = lineWith(frame, "It failed.");
    expect(notice).toContain(`${RED}It failed.`);
    expect(notice.startsWith(` ${GREEN}│`)).toBe(true); // Inside the card.
    expect(frame.split("\n").findIndex((line) => line.includes("It failed."))).toBe(frame.split("\n").findIndex((line) => line.includes("❯")) + 1);
  });

  it("moves the inverse green with the selection", async () => {
    const view = dialog();
    expect(lineWith(view.lastFrame() ?? "", "Yes")).toContain(`${INVERSE}${GREEN}❯ Yes`);
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("A page"); });
    await press(view.stdin, RIGHT_ARROW);
    await vi.waitFor(() => { expect(lineWith(view.lastFrame() ?? "", "Not now")).toContain(`${INVERSE}${GREEN}❯ Not now`); });
    expect(lineWith(view.lastFrame() ?? "", "Yes")).toContain(`${DIM}  Yes`);
  });
});
