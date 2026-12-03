import { Box, Text } from "ink";
import { DETAILS_HINTS, FULL_CHROME_ROWS, detailsWindow } from "./description.js";
import { HintLine } from "./hint-line.js";
import { fitHints } from "./hints.js";
import { INDENT } from "../lib/indent.js";
import { Panel, PANEL_FRAME_WIDTH } from "./panel.js";
import { CodeLine } from "./code-line.js";
import { fit } from "../../text.js";

interface DetailsProps {
  title: string;
  details: readonly string[];
  scroll: number;
  width: number;
}

/**
 * The details popup, shared by the screens: a framed box titled with the focused item's label, drawn above the hint line in the place of the
 * description bar, with the screen's own content still visible above it. `textRows` lines of the text show, scrolled from `scroll`, and the last
 * one says `+N more` while there is more below. The screen owns the keys (`?` and Escape close it, the arrows scroll it) and the hint line.
 */
export function DetailsPopup({ title, details, scroll, width, textRows }: DetailsProps & { textRows: number }) {
  const window = detailsWindow(details, scroll, textRows);
  const inner = Math.max(0, width - PANEL_FRAME_WIDTH);
  return (
    <Panel title={title} width={width} rows={textRows} framed>
      {window.lines.map((line, index) => (
        <Text key={index} wrap="truncate" dimColor={window.more && index === window.lines.length - 1}><CodeLine line={line} width={inner} /></Text>
      ))}
    </Panel>
  );
}

/**
 * The details over the whole screen, for a height too small for the popup to keep a few lines: the title, a blank line, the text, and the hint
 * line, as the details view always was.
 */
export function DetailsView({ title, details, scroll, height, width }: DetailsProps & { height: number }) {
  const rows = Math.max(0, Math.floor(height) - FULL_CHROME_ROWS);
  const window = detailsWindow(details, scroll, rows);
  const inner = Math.max(0, width - INDENT.length);
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {height >= FULL_CHROME_ROWS && <Text bold wrap="truncate">{INDENT}{fit(title, inner, false)}</Text>}
      {height >= FULL_CHROME_ROWS && <Text> </Text>}
      {window.lines.map((line, index) => (
        <Text key={index} wrap="truncate" dimColor={window.more && index === window.lines.length - 1}>{INDENT}<CodeLine line={line} width={inner} /></Text>
      ))}
      <Box flexGrow={1} />
      {height >= 1 && <HintLine items={fitHints(DETAILS_HINTS, width)} />}
    </Box>
  );
}
