import { Box, Text, useInput } from "ink";
import type { SkillsView } from "../inventory/skills-view.js";
import { DetailsView } from "./details-view.js";
import { skillsHintItems } from "./hints.js";
import { INDENT } from "./indent.js";
import { HEADER_STYLE, agentColor } from "./row.js";
import { statePieces } from "./pieces.js";
import { ScreenFooter } from "./screen-footer.js";
import { moveSelection } from "./selection.js";
import { skillsLayout } from "./skills-layout.js";
import { skillsHeaderLine, skillPieces } from "./skills-table.js";
import { skillTexts } from "./skills-texts.js";
import { cellWidth, printable } from "../text.js";
import { useDetails } from "./use-details.js";
import { useLatest } from "./use-latest.js";
import { scrollTop } from "./window.js";

export interface SkillsScreenProps {
  /** The skill rows and the fixed state lines. */
  view: SkillsView;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /**
   * True while another owner has taken the keys in the same tick, before this screen has gone (the shell sets a ref when it goes back to Home).
   * Read at the top of every key.
   */
  blocked?: () => boolean;
  /** Escape, when no popup is open: back to Home. */
  onClose: () => void;
  /** `q`: quit Mirante. Ctrl+C is the shell's, in App. */
  onQuit: () => void;
}

const SKILLS_TITLE = "Skills";
/** Lines of the screen that the popup keeps besides the hint line: the column header and the selected row. */
const POPUP_KEEPS = 2;
/** The marker of the selected row, so the selection reads without colour. */
const MARK = { on: "> ", off: "  " } as const;

/**
 * The Skills area: the user-level skills of Claude Code and Codex, folder names only, in a scrolling list with a selection. The description bar
 * says where the selected skill comes from and `?` opens the longer text. Read-only. It owns its keys while it is mounted: Up, Down, `j`, `k`
 * move, `?` opens the details, Escape closes them or goes back to Home, `q` quits, and every other key is ignored. Every line is one line of
 * the width, cut and never wrapped.
 */
export function SkillsScreen({ view, height, width, blocked, onClose, onQuit }: SkillsScreenProps) {
  const [selected, getSelected, setSelected] = useLatest(0);
  const [top, getTop, setTop] = useLatest(0);
  const count = view.rows.length;
  const row = view.rows[Math.min(selected, Math.max(0, count - 1))];
  const focus = row === undefined ? undefined : { label: printable(row.name), texts: skillTexts(row) };
  const details = useDetails({ item: focus, height, keep: POPUP_KEEPS });
  const layout = skillsLayout(height - details.popupRows, { rows: count, states: view.states.length, barRows: details.bar });

  function move(delta: number): void {
    // From the row that is drawn as selected: a list that became shorter than the selection moves from its last row.
    const next = moveSelection(Math.min(getSelected(), Math.max(0, count - 1)), delta, count);
    setSelected(next);
    setTop(scrollTop(getTop(), next, layout.rows, count));
  }

  useInput((input, key) => {
    // The screen's props only take effect after a render, so a key that arrives in the same tick as the Escape that closed it (`blocked`) still
    // reaches this handler. Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App). Text that arrives in one read (a paste) is one string and matches nothing.
    if (blocked?.() || key.ctrl || key.meta) return;
    if (details.key(input, key)) return;
    if (key.escape) onClose();
    else if (input === "q") onQuit();
    else if (key.upArrow || input === "k") move(-1);
    else if (key.downArrow || input === "j") move(1);
  });

  if (details.geometry?.mode === "full" && focus) return <DetailsView title={focus.label} details={focus.texts.details} scroll={details.scroll} height={height} width={width} />;
  const inner = Math.max(0, width - 2 * cellWidth(INDENT) - MARK.on.length);
  const shownTop = scrollTop(top, selected, layout.rows, count);
  const chosen = Math.min(selected, Math.max(0, count - 1));
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.title && <Text bold wrap="truncate">{INDENT}{SKILLS_TITLE}</Text>}
      {layout.gap && <Text> </Text>}
      {layout.header && <Text bold={HEADER_STYLE.bold} color={HEADER_STYLE.color} wrap="truncate">{INDENT}{MARK.off}{skillsHeaderLine(inner)}</Text>}
      {view.rows.slice(shownTop, shownTop + layout.rows).map((item, offset) => {
        const pieces = skillPieces(item, inner);
        const isSelected = shownTop + offset === chosen;
        return (
          <Text key={item.name} wrap="truncate" inverse={isSelected}>
            {INDENT}{isSelected ? MARK.on : MARK.off}
            {pieces.map((piece, at) => <Text key={at} color={piece.provider === undefined || isSelected ? undefined : agentColor(piece.provider)}>{piece.text}</Text>)}
          </Text>
        );
      })}
      {view.states.slice(0, layout.states).map((line, index) => (
        <Text key={index} wrap="truncate">
          {INDENT}
          {statePieces(line, width - cellWidth(INDENT)).map((piece, at) => <Text key={at} color={piece.provider === undefined ? undefined : agentColor(piece.provider)}>{piece.text}</Text>)}
        </Text>
      ))}
      <Box flexGrow={1} />
      <ScreenFooter details={details} item={focus} width={width} bar={layout.bar} hints={layout.hints} items={skillsHintItems(row !== undefined)} />
    </Box>
  );
}
