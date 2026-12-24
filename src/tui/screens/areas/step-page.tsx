import type { ReactNode } from "react";
import { Box, Text } from "ink";
import { cellWidth, fit } from "../../../text.js";
import { ACCENT_COLOR } from "../../components/accent.js";
import type { HintItem } from "../../components/hints.js";
import { PANEL_FRAME_WIDTH, Panel } from "../../components/panel.js";
import { ScreenFooter } from "../../components/screen-footer.js";
import { TextField } from "../../components/text-field.js";
import { INDENT } from "../../lib/indent.js";
import type { AreaLayout } from "./area-layout.js";

/** The details the footer would draw: a step page has none. */
const NO_DETAILS = { geometry: undefined, scroll: 0 };

/** What starts a row: nothing inside the panel (its padding is the margin), else the page's one-column indent. */
export const pageMargin = (layout: AreaLayout): string => (layout.framed ? "" : INDENT);

/** Columns a row has inside the panel, or inside the page's indent when there is no frame. */
export const innerWidth = (layout: AreaLayout, width: number): number => Math.max(0, layout.framed ? width - PANEL_FRAME_WIDTH : width - 2 * cellWidth(INDENT));

/** The one field of an input step: what was typed, or one mark per character for a password. */
export function fieldRow(value: string, masked: boolean, layout: AreaLayout, width: number) {
  const margin = pageMargin(layout);
  return <TextField key="field" prefix={margin} value={value} masked={masked} width={cellWidth(margin) + innerWidth(layout, width)} />;
}

interface StepPageProps {
  /** The page's name, in the top border (or on its own line without a frame), and the label of the resting text. */
  title: string;
  /** After the title in the border: the backup file's name. */
  detail?: string;
  /** At the right of the border. */
  right?: string;
  layout: AreaLayout;
  height: number;
  width: number;
  /** The dim line above the rows that says what they are, or what to type. */
  header: string;
  /** The rows in their window, each starting with `pageMargin`. */
  rows: ReactNode[];
  /** Drawn right under the panel, before the lines under it (the Restore button). */
  under?: ReactNode;
  /** The lines under the panel, as many as the layout keeps. */
  states: readonly string[];
  /** The status line's text while nothing else is said. */
  resting?: string;
  hints: HintItem[];
  /** A refusal or failure, in red on the status line. */
  notice?: string;
  /** What runs, with the spinner, on the status line. */
  progress?: string;
}

/**
 * One step of a backup page (the Restore and Create pages): a green panel with the title, the line that says what to do, and the rows (or, without a frame,
 * the title, a blank line, and the same lines), the lines under it, the status line, and the hints. Every line is cut to the width.
 */
export function StepPage({ title, detail, right, layout, height, width, header, rows, under, states, resting, hints, notice, progress }: StepPageProps) {
  const margin = pageMargin(layout);
  const headerLine = layout.header && <Text key="header" dimColor wrap="truncate">{margin}{header}</Text>;
  const item = resting === undefined ? undefined : { label: title, texts: { short: resting, details: [] } };
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.framed
        ? <Panel title={title} detail={detail} right={right} width={width} rows={Number(layout.header) + layout.rows} framed color={ACCENT_COLOR}>{headerLine}{rows}</Panel>
        : <>
          {layout.title && <Text bold wrap="truncate">{INDENT}{title}</Text>}
          {layout.gap && <Text> </Text>}
          {headerLine}
          {rows}
        </>}
      {under}
      {states.slice(0, layout.states).map((line, index) => (
        <Text key={index} wrap="truncate">{INDENT}{fit(line, Math.max(0, width - cellWidth(INDENT)), false)}</Text>
      ))}
      <Box flexGrow={1} />
      <ScreenFooter details={NO_DETAILS} item={item} width={width} bar={layout.bar} hints={layout.hints} items={hints} notice={notice} progress={progress} />
    </Box>
  );
}
