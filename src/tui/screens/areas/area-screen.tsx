import { Box, Text, useInput } from "ink";
import type { StateLine } from "../../../inventory/state-line.js";
import { areaLayout } from "./area-layout.js";
import type { DetailsItem } from "../../components/description.js";
import { DetailsView } from "../../components/details-view.js";
import { areaHintItems } from "../../components/hints.js";
import { INDENT } from "../../lib/indent.js";
import { HEADER_STYLE, agentColor } from "../../lib/row.js";
import { statePieces } from "../../components/pieces.js";
import type { Piece } from "../../components/pieces.js";
import { ScreenFooter } from "../../components/screen-footer.js";
import { moveSelection } from "../../lib/selection.js";
import { cellWidth } from "../../../text.js";
import { useDetails } from "../../hooks/use-details.js";
import { useLatest } from "../../hooks/use-latest.js";
import { scrollTop } from "../../lib/window.js";

/** What an inventory area draws: the rows (selectable), then the fixed state lines. */
export interface AreaView<Row> {
  rows: Row[];
  states: StateLine[];
}

/** What one area (Skills, MCP servers) gives the shared screen: its title, its column header, how a row is drawn, and what a row says about itself. */
export interface AreaSpec<Row> {
  title: string;
  /** The column header as text, for a line `width` cells wide. */
  header: (width: number) => string;
  /** The pieces of a row, never wider than `width`. */
  pieces: (row: Row, width: number) => Piece[];
  /** The selected row as the details need it: its label (the popup's title) and its fixed texts. */
  item: (row: Row) => DetailsItem;
}

export interface AreaScreenProps<Row> {
  /** The rows and the fixed state lines. */
  view: AreaView<Row>;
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
  /** `q`: quit Jarbas. Ctrl+C is the shell's, in App. */
  onQuit: () => void;
}

/** Lines of the screen that the popup keeps besides the hint line: the column header and the selected row. */
const POPUP_KEEPS = 2;
/** The marker of the selected row, so the selection reads without colour. */
const MARK = { on: "> ", off: "  " } as const;

/**
 * An inventory area with a selection: the title, a blank line, the column header, a scrolling list of rows with the selected one marked and
 * inverted, the fixed state lines under the rows, and the description bar and hint line at the bottom, with `?` opening the details of the
 * selected row. The one owner of selection, scrolling, and keys for the Skills and the MCP servers areas; each passes an `AreaSpec`. Read-only.
 * It owns its keys while it is mounted: Up, Down, `j`, `k` move, `?` opens the details, Escape closes them or goes back to Home, `q` quits, and
 * every other key is ignored. Every line is one line of the width, cut and never wrapped.
 */
export function AreaScreen<Row>({ area, view, height, width, blocked, onClose, onQuit }: AreaScreenProps<Row> & { area: AreaSpec<Row> }) {
  const [selected, getSelected, setSelected] = useLatest(0);
  const [top, getTop, setTop] = useLatest(0);
  const count = view.rows.length;
  const chosen = Math.min(selected, Math.max(0, count - 1));
  const row = view.rows[chosen];
  const focus = row === undefined ? undefined : area.item(row);
  const details = useDetails({ item: focus, height, keep: POPUP_KEEPS });
  const layout = areaLayout(height - details.popupRows, { rows: count, states: view.states.length, barRows: details.bar });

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
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.title && <Text bold wrap="truncate">{INDENT}{area.title}</Text>}
      {layout.gap && <Text> </Text>}
      {layout.header && <Text bold={HEADER_STYLE.bold} color={HEADER_STYLE.color} wrap="truncate">{INDENT}{MARK.off}{area.header(inner)}</Text>}
      {view.rows.slice(shownTop, shownTop + layout.rows).map((item, offset) => {
        const isSelected = shownTop + offset === chosen;
        return (
          <Text key={shownTop + offset} wrap="truncate" inverse={isSelected}>
            {INDENT}{isSelected ? MARK.on : MARK.off}
            {area.pieces(item, inner).map((piece, at) => <Text key={at} color={piece.provider === undefined || isSelected ? undefined : agentColor(piece.provider)} dimColor={piece.dim}>{piece.text}</Text>)}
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
      <ScreenFooter details={details} item={focus} width={width} bar={layout.bar} hints={layout.hints} items={areaHintItems(row !== undefined)} />
    </Box>
  );
}
