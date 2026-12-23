import { Box, Text } from "ink";
import { fitStart } from "../../../../text.js";
import { Card, cardTextWidth } from "../../../components/card.js";
import { HintLine } from "../../../components/hint-line.js";
import { fitHints } from "../../../components/hints.js";
import type { HintItem } from "../../../components/hints.js";
import { ROW_MARK_WIDTH, RowMark } from "../../../components/row-mark.js";
import { TextField } from "../../../components/text-field.js";
import { INDENT } from "../../../lib/indent.js";
import { FAILURE_COLOR } from "../../../lib/row.js";
import { scrollTop } from "../../../lib/window.js";
import { folderDialogLayout } from "./folder-dialog-layout.js";

interface FolderDialogProps {
  /** The page's title line. */
  title: string;
  /** The project's original folder, already made printable: the card's heading, cut from its start. */
  folder: string;
  /** The line that says what the lines are for. */
  intro: string;
  /** The lines to pick from, already printable. While `field` is given, the last one is drawn as the typed folder instead. */
  lines: readonly string[];
  selected: number;
  /** The first line of the window, as the page keeps it. */
  top: number;
  /** The typed folder, once "Type another folder" was chosen. */
  field?: string;
  /** The refusal of the last typed folder, in red under the lines. */
  notice?: string;
  hints: readonly HintItem[];
  height: number;
  width: number;
}

/**
 * The folder dialog of one project, drawn in place of the list as the confirm dialog is: the page title, then a card with the project's original
 * folder, what to pick, and the lines (the selected one marked and inverse), the last of which becomes the typed folder; a refusal in red under them;
 * the hints at the bottom. It only draws: the page owns the keys and the state.
 */
export function FolderDialog({ title, folder, intro, lines, selected, top, field, notice, hints, height, width }: FolderDialogProps) {
  const layout = folderDialogLayout(height, width, { rows: lines.length, notice: notice !== undefined });
  const text = cardTextWidth(layout.cardWidth, layout.framed);
  const first = scrollTop(top, selected, layout.rows, lines.length);
  const shown = lines.slice(first, first + layout.rows);
  const inCard = layout.heading || layout.intro || layout.rows > 0 || layout.notice;
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.title && <Text bold wrap="truncate">{INDENT}{title}</Text>}
      {layout.titleGap && <Text> </Text>}
      {inCard && (
        <Card width={layout.cardWidth} heading={layout.heading ? fitStart(folder, text) : undefined} framed={layout.framed}>
          {layout.headingGap && <Text> </Text>}
          {layout.intro && <Text dimColor wrap="truncate">{intro}</Text>}
          {shown.map((line, offset) => {
            const index = first + offset;
            const isSelected = index === selected;
            if (field !== undefined && index === lines.length - 1) {
              return <Text key={index} wrap="truncate"><RowMark selected={isSelected} /><TextField value={field} width={Math.max(0, text - ROW_MARK_WIDTH)} /></Text>;
            }
            return <Text key={index} wrap="truncate" inverse={isSelected}><RowMark selected={isSelected} />{fitStart(line, Math.max(0, text - ROW_MARK_WIDTH))}</Text>;
          })}
          {layout.notice && <Text color={FAILURE_COLOR} wrap="truncate">{notice}</Text>}
        </Card>
      )}
      <Box flexGrow={1} />
      {layout.hints && <HintLine items={fitHints(hints, width)} />}
    </Box>
  );
}
