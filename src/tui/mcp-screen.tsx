import { Box, Text, useInput } from "ink";
import type { McpView } from "../inventory/mcp-view.js";
import { HintLine } from "./hint-line.js";
import { fitHints, mcpHintItems } from "./hints.js";
import { mcpLayout } from "./mcp-layout.js";
import { mcpHeaderLine, mcpPieces } from "./mcp-table.js";
import { PANEL_FRAME_WIDTH, Panel } from "./panel.js";
import { HEADER_STYLE, agentColor } from "./row.js";

export interface McpScreenProps {
  /** The lines of the MCP servers block. */
  view: McpView;
  /** Rows the whole screen may use: the block and the key hints. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /**
   * True while another owner has taken the keys in the same tick, before this screen has gone (the shell sets a ref when it goes back
   * to Home). Read at the top of every key.
   */
  blocked?: () => boolean;
  /** Escape: back to Home. */
  onClose: () => void;
  /** `q`: quit Mirante. Ctrl+C is the shell's, in App. */
  onQuit: () => void;
}

export const MCP_TITLE = "MCP servers";

/**
 * The MCP servers area: the user-level servers of Claude Code and Codex, name and type only. Read-only. It owns its keys while it is
 * mounted: Escape goes back to Home, `q` quits, and every other key is ignored. Every line is one line of the width, cut and never wrapped.
 */
export function McpScreen({ view, height, width, blocked, onClose, onQuit }: McpScreenProps) {
  const layout = mcpLayout(height, { lines: view.lines.length, table: view.table });
  const inner = layout.framed ? Math.max(0, width - PANEL_FRAME_WIDTH) : width;
  const lines = layout.more > 0 ? [...view.lines.slice(0, layout.lines - 1), { kind: "note" as const, text: `+${String(layout.more)} more` }] : view.lines;

  useInput((input, key) => {
    // The screen's props only take effect after a render, so a key that arrives in the same tick as the Escape that closed it (`blocked`) still
    // reaches this handler. Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App). Text that arrives in one read (a paste) is one string and matches nothing.
    if (blocked?.() || key.ctrl || key.meta) return;
    if (key.escape) onClose();
    else if (input === "q") onQuit();
  });

  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      <Panel title={MCP_TITLE} width={width} rows={layout.lines + Number(layout.header)} framed={layout.framed}>
        {layout.header && <Text bold={HEADER_STYLE.bold} color={HEADER_STYLE.color} wrap="truncate">{mcpHeaderLine(inner)}</Text>}
        {lines.slice(0, layout.lines).map((item, index) => (
          <Text key={index} wrap="truncate">
            {mcpPieces(item, inner).map((piece, at) => (
              <Text key={at} color={piece.provider === undefined ? undefined : agentColor(piece.provider)} dimColor={piece.dim}>{piece.text}</Text>
            ))}
          </Text>
        ))}
      </Panel>
      <Box flexGrow={1} />
      {layout.hints && <HintLine items={fitHints(mcpHintItems(), width)} />}
    </Box>
  );
}
