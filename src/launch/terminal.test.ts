import { describe, expect, it } from "vitest";
import { TERMINAL_FACTORIES, TERMINAL_ORDER } from "./terminal.js";

describe("the terminal list", () => {
  it("orders every terminal that has a factory, each once: one left out of the order would compile and never be shown", () => {
    expect([...TERMINAL_ORDER].sort()).toEqual(Object.keys(TERMINAL_FACTORIES).sort());
  });
});
