import { vi } from "vitest";
import { render } from "ink-testing-library";
import type { Provider } from "../src/catalog/catalog.js";
import { SetupScreen } from "../src/tui/screens/setup/setup-screen.js";
import type { SetupScreenProps } from "../src/tui/screens/setup/setup-screen.js";

export const DEFAULTS = { clis: ["claude-code", "codex"] as Provider[], features: ["sync" as const] };
const FOUND = new Set<Provider>(["claude-code", "codex"]);

/** The line of an option (it has a checkbox), as `> [x] Codex`. */
export const opt = (view: { lines: () => string[] }, label: string): string => view.lines().find((line) => line.includes(label) && /\[[x ]\]/.test(line)) ?? "";

/** The Setup screen over fakes: the first start at 80 by 24, with the lines of the last frame. */
export function draw(props: Partial<SetupScreenProps> = {}) {
  const onSave = vi.fn();
  const onLeave = vi.fn();
  const onQuit = vi.fn();
  const view = render(<SetupScreen initial={DEFAULTS} installed={FOUND} first height={24} width={80} version="0.0.0" active onSave={onSave} onLeave={onLeave} onQuit={onQuit} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, onSave, onLeave, onQuit, lines };
}
