import { Box, Text, useInput } from "ink";
import { agentHintItems, fitHints } from "../../components/hints.js";
import { HintLine } from "../../components/hint-line.js";
import { ACCENT_COLOR, LIMIT_HIGH_COLOR } from "../../components/accent.js";
import { PANEL_FRAME_WIDTH, Panel } from "../../components/panel.js";
import { INDENT } from "../../lib/indent.js";
import { FAILURE_COLOR, PANEL_HEADER_STYLE } from "../../lib/row.js";
import { cellWidth, fit } from "../../../text.js";
import { agentLayout, labelWidth, overviewLine } from "./agent-layout.js";
import type { AgentOverview, LimitLevel } from "./agent-overview.js";

/** The colour of a usage limit's used part: the Jarbas green below 80%, the amber from 80%, red from 95%. The percent is always written next to it. */
export const LIMIT_COLORS: Record<LimitLevel, string> = { low: ACCENT_COLOR, high: LIMIT_HIGH_COLOR, critical: FAILURE_COLOR };

export interface AgentScreenProps {
  /** What the page shows: the title, the lines, and the note. */
  overview: AgentOverview;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /**
   * True while another owner has taken the keys in the same tick, before this screen has gone (the shell sets a ref when it goes back to Home).
   * Read at the top of every key.
   */
  blocked?: () => boolean;
  /** Escape: back to Home. */
  onClose: () => void;
}

/**
 * An agent's overview: a green panel titled with the CLI's full name, holding a two-column list of labels (dim) and values, not selectable; the note
 * of a CLI that is not checked under it, and the hint line at the bottom. A usage limit has a bar before its text. The one alert line of a Codex
 * account that could not be read is above the panel, in red. Read-only. Escape goes back to Home, and every other key is ignored (`q`
 * does nothing here: it quits only on Home, and Ctrl+C is the shell's). Where the height or the width has no room for the frame the page is unframed:
 * the title, a blank line, and the lines (see `agentLayout`). Every line is one line of the width, cut and never wrapped.
 */
export function AgentScreen({ overview, height, width, blocked, onClose }: AgentScreenProps) {
  useInput((_input, key) => {
    // The screen's props only take effect after a render, so a key that arrives in the same tick as the Escape that closed it (`blocked`) still reaches this handler.
    if (blocked?.() || key.ctrl || key.meta) return;
    if (key.escape) onClose();
  });

  const layout = agentLayout(height, width, { lines: overview.lines.length, note: overview.note !== undefined, alert: overview.alert !== undefined });
  const margin = layout.framed ? "" : INDENT;
  const inner = Math.max(0, layout.framed ? width - PANEL_FRAME_WIDTH : width - 2 * cellWidth(INDENT));
  const labels = labelWidth(overview.lines);
  const lines = overview.lines.slice(0, layout.lines).map((item) => {
    const piece = overviewLine(item, labels, inner);
    const bar = piece.bar === undefined || item.limit === undefined
      ? undefined
      : <><Text color={LIMIT_COLORS[item.limit.level]}>{piece.bar.used}</Text><Text dimColor>{piece.bar.rest}</Text></>;
    return <Text key={item.field} wrap="truncate">{margin}<Text {...PANEL_HEADER_STYLE}>{piece.label}</Text>{bar}{piece.value}</Text>;
  });
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.alert && overview.alert !== undefined && <Text color={FAILURE_COLOR} wrap="truncate">{INDENT}{fit(overview.alert, Math.max(0, width - 2 * cellWidth(INDENT)), false)}</Text>}
      {layout.framed
        ? <Panel title={overview.title} width={width} rows={layout.lines} framed color={ACCENT_COLOR}>{lines}</Panel>
        : <>
          {layout.title && <Text bold wrap="truncate">{INDENT}{fit(overview.title, inner, false)}</Text>}
          {layout.gap && <Text> </Text>}
          {lines}
        </>}
      {layout.note && overview.note !== undefined && <Text wrap="truncate">{INDENT}{fit(overview.note, inner, false)}</Text>}
      <Box flexGrow={1} />
      {layout.hints && <HintLine items={fitHints(agentHintItems(), width)} />}
    </Box>
  );
}
