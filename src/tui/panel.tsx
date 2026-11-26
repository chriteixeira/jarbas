import type { ReactNode } from "react";
import { Box, Text } from "ink";
import { borderTop } from "./border.js";

export interface PanelProps {
  title: string;
  /** Text at the right of the top border, such as the position counter. Must be printable. */
  right?: string;
  /** Text after the title, such as the scope of the list. Must be printable. It is the first thing cut when the line is narrow. */
  detail?: string;
  /** Columns of the whole panel, borders included. */
  width: number;
  /** Lines of content, borders not included. */
  rows: number;
  /** False draws the content alone, full width, without borders or title. */
  framed: boolean;
  children?: ReactNode;
}

/** Columns the frame takes from a framed panel's content: two borders and one space of padding on each side. */
export const PANEL_FRAME_WIDTH = 4;

/**
 * A rounded box with its title (and an optional detail after it and right-hand text) in the top border. Ink has no
 * title in a border, so the top line is drawn as text and the box under it has no top border.
 * Borders are dim, the texts are not. The panel takes exactly `rows + 2` lines, or `rows` unframed.
 */
export function Panel({ title, right = "", detail = "", width, rows, framed, children }: PanelProps) {
  const height = Math.max(0, rows);
  if (!framed) return <Box flexDirection="column" width={width} height={height} flexShrink={0} overflow="hidden">{children}</Box>;
  const top = borderTop(width, title, right, detail);
  return (
    <Box flexDirection="column" width={width} height={height + 2} flexShrink={0}>
      <Text wrap="truncate"><Text dimColor>{top.lead}</Text>{top.title}<Text dimColor>{top.fill}</Text>{top.right}<Text dimColor>{top.tail}</Text></Text>
      <Box
        flexDirection="column" width={width} height={height + 1} flexShrink={0} overflow="hidden"
        borderStyle="round" borderTop={false} borderDimColor paddingX={1}
      >
        {children}
      </Box>
    </Box>
  );
}
