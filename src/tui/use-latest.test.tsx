import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import { useLatest } from "./use-latest.js";

afterEach(() => { cleanup(); });

type Latest = readonly [value: number, get: () => number, set: (next: number) => void];

function draw() {
  const seen: { current?: Latest } = {};
  function Probe() {
    const latest = useLatest(0);
    useEffect(() => { seen.current = latest; });
    return <Text>value {latest[0]}</Text>;
  }
  const view = render(<Probe />);
  return { view, latest: (): Latest => { if (!seen.current) throw new Error("not rendered"); return seen.current; } };
}

describe("useLatest", () => {
  it("gives the getter the value at once, before any render, and the render value after one: two writes in a row each start from the last", async () => {
    const { view, latest } = draw();
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("value 0"); });
    const [value, get, set] = latest();
    set(get() + 1);
    set(get() + 1);
    expect(get()).toBe(2);
    expect(value).toBe(0); // The render value of this closure is as stale as the one a key handler would hold.
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("value 2"); });
    expect(latest()[1]()).toBe(2);
  });
});
