import { Box, Text, useInput } from "ink";
import { agentHintItems, fitHints } from "../../components/hints.js";
import { HintLine } from "../../components/hint-line.js";
import { ACCENT_COLOR, LIMIT_HIGH_COLOR } from "../../components/accent.js";
import { PANEL_FRAME_WIDTH, Panel } from "../../components/panel.js";
import { INDENT } from "../../lib/indent.js";
import { FAILURE_COLOR, PANEL_HEADER_STYLE } from "../../lib/row.js";
import { StatusLine } from "../../components/status-line.js";
import { cellWidth, fit } from "../../../text.js";
import { agentLayout, labelWidth, overviewLine } from "./agent-layout.js";
import type { AgentOverview, LimitLevel, OverviewLine, OverviewSection } from "./agent-overview.js";

/** The colour of a usage limit's used part: the Jarbas green below 80%, the amber from 80%, red from 95%. The percent is always written next to it. */
export const LIMIT_COLORS: Record<LimitLevel, string> = { low: ACCENT_COLOR, high: LIMIT_HIGH_COLOR, critical: FAILURE_COLOR };

export interface AgentScreenProps {
  /** What the page shows: the title, the sections, the note, and the status. */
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
  /** `r`: reads this CLI's account again. The app decides whether it may (the hints list `r` only when `overview.refresh`). Absent: `r` does nothing. */
  onRefresh?: () => void;
}

/** One drawn line of the overview: the label dim, the bar of a usage limit in its level's colour, and the value (dim when it is not there yet). */
function OverviewText({ item, labels, width, margin }: { item: OverviewLine; labels: number; width: number; margin: string }) {
  const piece = overviewLine(item, labels, width);
  const bar = piece.bar === undefined || item.limit === undefined
    ? undefined
    : <><Text color={LIMIT_COLORS[item.limit.level]}>{piece.bar.used}</Text><Text dimColor>{piece.bar.rest}</Text></>;
  return <Text wrap="truncate">{margin}<Text {...PANEL_HEADER_STYLE}>{piece.label}</Text>{bar}<Text dimColor={item.dim === true}>{piece.value}</Text></Text>;
}

/** The sections with only the first `count` lines, counted across them; a section left with no line is dropped. */
function shownSections(sections: readonly OverviewSection[], count: number): OverviewSection[] {
  let left = count;
  return sections.flatMap((section) => {
    const lines = section.lines.slice(0, Math.max(0, left));
    left -= lines.length;
    return lines.length === 0 ? [] : [{ ...section, lines }];
  });
}

/**
 * An agent's overview: the CLI's own green panel, titled with its full name, then for Claude Code and Codex the Account and Usage limits panels,
 * each a two-column list of labels (dim) and values, not selectable, with the label column shared so the values line up. A value not read yet is a
 * dim `-`; a usage limit has a bar before its text. The note of a CLI that is not checked is under the panels, and the status line (what runs, with
 * a spinner, or the failed account read in red) is directly above the hint line. Read-only. Escape goes back to Home, `r` reads the account again
 * (`onRefresh`), and every other key is ignored (`q` does nothing here: it quits only on Home, and Ctrl+C is the shell's). Where the height has no room for the panels the sections share one
 * frame, a blank line between them, and with less room (or below 40 columns) the page is unframed: the title, a blank line, and the lines (see
 * `agentLayout`). Every line is one line of the width, cut and never wrapped.
 */
export function AgentScreen({ overview, height, width, blocked, onClose, onRefresh }: AgentScreenProps) {
  useInput((input, key) => {
    // The screen's props only take effect after a render, so a key that arrives in the same tick as the Escape that closed it (`blocked`) still reaches this handler.
    if (blocked?.() || key.ctrl || key.meta) return;
    if (key.escape) onClose();
    else if (input === "r") onRefresh?.();
  });

  const { sections } = overview;
  const layout = agentLayout(height, width, { sections: sections.map((section) => section.lines.length), note: overview.note !== undefined });
  const framed = layout.frames !== "none";
  const margin = framed ? "" : INDENT;
  const inner = Math.max(0, framed ? width - PANEL_FRAME_WIDTH : width - 2 * cellWidth(INDENT));
  const labels = labelWidth(sections.flatMap((section) => section.lines));
  const shown = shownSections(sections, layout.lines);
  const linesOf = (section: OverviewSection) => section.lines.map((item) => <OverviewText key={item.field} item={item} labels={labels} width={inner} margin={margin} />);
  const joined = shown.flatMap((section, index) => [...(index > 0 && layout.breaks ? [<Text key={`break-${section.key}`}> </Text>] : []), ...linesOf(section)]);
  const rows = layout.lines + (layout.breaks ? Math.max(0, shown.length - 1) : 0);
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.frames === "each" && shown.map((section) => (
        <Panel key={section.key} title={section.title} width={width} rows={section.lines.length} framed color={ACCENT_COLOR}>{linesOf(section)}</Panel>
      ))}
      {layout.frames === "one" && <Panel title={overview.title} width={width} rows={rows} framed color={ACCENT_COLOR}>{joined}</Panel>}
      {layout.frames === "none" && <>
        {layout.title && <Text bold wrap="truncate">{INDENT}{fit(overview.title, inner, false)}</Text>}
        {layout.gap && <Text> </Text>}
        {joined}
      </>}
      {layout.note && overview.note !== undefined && <Text wrap="truncate">{INDENT}{fit(overview.note, inner, false)}</Text>}
      <Box flexGrow={1} />
      {layout.status && <StatusLine status={overview.status} width={width} />}
      {layout.hints && <HintLine items={fitHints(agentHintItems(overview.refresh), width)} />}
    </Box>
  );
}
