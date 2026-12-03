import { useRef, useState } from "react";
import { Box, Text, useInput } from "ink";
import type { SkillsView } from "../inventory/skills-view.js";
import { DescriptionBar } from "./description-bar.js";
import { DETAILS_HINTS, barRows, detailsGeometry, detailsMaxScroll } from "./description.js";
import { DetailsPopup, DetailsView } from "./details-view.js";
import { HintLine } from "./hint-line.js";
import { fitHints, skillsHintItems } from "./hints.js";
import { HOME_INDENT } from "./home-lines.js";
import { HEADER_STYLE, agentColor } from "./row.js";
import { moveSelection } from "./selection.js";
import { skillsLayout } from "./skills-layout.js";
import { skillsHeaderLine, skillPieces, skillStatePieces } from "./skills-table.js";
import { skillTexts } from "./skills-texts.js";
import { cellWidth, printable } from "./text.js";
import { useDetails } from "./use-details.js";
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

export const SKILLS_TITLE = "Skills";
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
  const [selected, setSelected] = useState(0);
  const [top, setTop] = useState(0);
  // The selection and the window as the last key left them: state changes only after a render, and two keys before one must both count.
  const selectedNow = useRef(0);
  const topNow = useRef(0);
  const details = useDetails();
  const count = view.rows.length;
  const row = view.rows[Math.min(selected, Math.max(0, count - 1))];
  const texts = row === undefined ? undefined : skillTexts(row);
  const geometry = details.open && texts !== undefined ? detailsGeometry(height, texts.details.length, POPUP_KEEPS) : undefined;
  const popupRows = geometry?.mode === "popup" ? geometry.rows : 0;
  const layout = skillsLayout(height - popupRows, { rows: count, states: view.states.length, barRows: popupRows > 0 ? 0 : barRows(texts) });

  function move(delta: number): void {
    // From the row that is drawn as selected: a list that became shorter than the selection moves from its last row.
    const next = moveSelection(Math.min(selectedNow.current, Math.max(0, count - 1)), delta, count);
    selectedNow.current = next;
    topNow.current = scrollTop(topNow.current, next, layout.rows, count);
    setSelected(next);
    setTop(topNow.current);
  }

  useInput((input, key) => {
    // The screen's props only take effect after a render, so a key that arrives in the same tick as the Escape that closed it (`blocked`) still
    // reaches this handler. Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App). Text that arrives in one read (a paste) is one string and matches nothing.
    if (blocked?.() || key.ctrl || key.meta) return;
    if (details.isOpen()) {
      const lines = texts?.details.length ?? 0;
      const open = detailsGeometry(height, lines, POPUP_KEEPS);
      details.key(input, key, open.textRows, detailsMaxScroll(lines, open));
    } else if (key.escape) onClose();
    else if (input === "q") onQuit();
    else if (key.upArrow || input === "k") move(-1);
    else if (key.downArrow || input === "j") move(1);
    else if (input === "?" && texts !== undefined) details.show();
  });

  if (geometry?.mode === "full" && row !== undefined) return <DetailsView title={printable(row.name)} details={texts?.details ?? []} scroll={details.scroll} height={height} width={width} />;
  const inner = Math.max(0, width - 2 * cellWidth(HOME_INDENT) - MARK.on.length);
  const shownTop = scrollTop(top, selected, layout.rows, count);
  const chosen = Math.min(selected, Math.max(0, count - 1));
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.title && <Text bold wrap="truncate">{HOME_INDENT}{SKILLS_TITLE}</Text>}
      {layout.gap && <Text> </Text>}
      {layout.header && <Text bold={HEADER_STYLE.bold} color={HEADER_STYLE.color} wrap="truncate">{HOME_INDENT}{MARK.off}{skillsHeaderLine(inner)}</Text>}
      {view.rows.slice(shownTop, shownTop + layout.rows).map((item, offset) => {
        const pieces = skillPieces(item, inner);
        const isSelected = shownTop + offset === chosen;
        return (
          <Text key={item.name} wrap="truncate" inverse={isSelected}>
            {HOME_INDENT}{isSelected ? MARK.on : MARK.off}
            {pieces.map((piece, at) => <Text key={at} color={piece.provider === undefined || isSelected ? undefined : agentColor(piece.provider)}>{piece.text}</Text>)}
          </Text>
        );
      })}
      {view.states.slice(0, layout.states).map((line, index) => (
        <Text key={index} wrap="truncate">
          {HOME_INDENT}
          {skillStatePieces(line, width - cellWidth(HOME_INDENT)).map((piece, at) => <Text key={at} color={piece.provider === undefined ? undefined : agentColor(piece.provider)}>{piece.text}</Text>)}
        </Text>
      ))}
      <Box flexGrow={1} />
      {geometry?.mode === "popup" && row !== undefined && <DetailsPopup title={printable(row.name)} details={texts?.details ?? []} scroll={details.scroll} width={width} textRows={geometry.textRows} />}
      {layout.bar && <DescriptionBar texts={texts} width={width} />}
      {layout.hints && <HintLine items={fitHints(geometry === undefined ? skillsHintItems(row !== undefined) : [...DETAILS_HINTS], width)} />}
    </Box>
  );
}
