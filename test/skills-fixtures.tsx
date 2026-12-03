import { vi } from "vitest";
import { render } from "ink-testing-library";
import type { Provider } from "../src/catalog/catalog.js";
import type { SkillSource } from "../src/inventory/skills/skills-read.js";
import type { SkillAgent, SkillRow, SkillsView } from "../src/inventory/skills/skills-view.js";
import { SkillsScreen } from "../src/tui/screens/areas/skills/skills-screen.js";
import type { SkillsScreenProps } from "../src/tui/screens/areas/skills/skills-screen.js";

/** A row of a skill: every CLI in `providers` has it from `sources`, or `agents` says each CLI's own sources (a mixed row). */
export const skill = (name: string, options: { providers?: Provider[]; sources?: SkillSource[]; agents?: SkillAgent[] } = {}): SkillRow => ({
  name, agents: options.agents ?? (options.providers ?? ["claude-code"]).map((provider) => ({ provider, sources: options.sources ?? ["own"] })),
});
export const FEW: SkillsView = {
  rows: [
    skill("code-review", { providers: ["claude-code", "codex"] }),
    skill("imagegen", { providers: ["codex"], sources: ["built-in"] }),
    skill("pdf", { sources: ["synced"] }),
  ],
  states: [],
};
export const MANY: SkillsView = { rows: Array.from({ length: 15 }, (_, index) => skill(`skill-${String(index).padStart(2, "0")}`)), states: [] };

/** The Skills screen over fakes: 24 rows, 80 columns, and the lines, the selected row, and the popup's top line as helpers. */
export function draw(props: Partial<SkillsScreenProps> = {}) {
  const onClose = vi.fn();
  const onQuit = vi.fn();
  const view = render(<SkillsScreen view={FEW} height={24} width={80} onClose={onClose} onQuit={onQuit} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  const selected = (): string => lines().find((line) => line.startsWith(" > ")) ?? "";
  const popupTitle = (): string => lines().find((line) => line.startsWith("╭─")) ?? "";
  return { ...view, onClose, onQuit, lines, selected, popupTitle };
}
