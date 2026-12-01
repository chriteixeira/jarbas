import { Box, Text, useInput } from "ink";
import type { InventoryRow } from "../inventory/rows.js";
import { HintLine } from "./hint-line.js";
import { fitHints, inventoryHintItems } from "./hints.js";
import { inventoryLayout } from "./inventory-layout.js";
import { headerLine, rowSegments } from "./inventory-table.js";
import { PANEL_FRAME_WIDTH, Panel } from "./panel.js";
import { HEADER_STYLE, agentColor } from "./row.js";

export interface InventoryScreenProps {
  rows: InventoryRow[];
  /** Rows the whole screen may use: the Inventory box and the key hints. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** Time zone of the Last used column. Defaults to the system zone; tests pass one. */
  timeZone?: string;
  /** `i` or Escape: back to the list. */
  onClose: () => void;
  /** `q`: quit Mirante. Ctrl+C is the shell's, in App. */
  onQuit: () => void;
}

export const INVENTORY_TITLE = "Inventory";

/**
 * The Inventory screen: what is installed per native CLI. Read-only. It owns its keys while it is
 * mounted: `i` and Escape go back, `q` quits, and every other key is ignored (the list's keys are off
 * while it is open). Every line is one line of the width, cut and never wrapped. The Agent cell of each row has
 * the agent's colour (the header keeps the header style); there is no selection here.
 */
export function InventoryScreen({ rows, height, width, timeZone, onClose, onQuit }: InventoryScreenProps) {
  const layout = inventoryLayout(height, rows.length);
  const inner = layout.borders ? Math.max(0, width - PANEL_FRAME_WIDTH) : width;

  useInput((input, key) => {
    // Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App). Text that arrives in
    // one read (a paste) is one string and matches nothing.
    if (key.ctrl || key.meta) return;
    if (key.escape || input === "i") onClose();
    else if (input === "q") onQuit();
  });

  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      <Panel title={INVENTORY_TITLE} width={width} rows={layout.rows + Number(layout.header)} framed={layout.borders}>
        {layout.header && <Text bold={HEADER_STYLE.bold} color={HEADER_STYLE.color} wrap="truncate">{headerLine(inner)}</Text>}
        {rows.slice(0, layout.rows).map((row) => {
          const { agent, rest } = rowSegments(row, inner, timeZone);
          return <Text key={row.provider} wrap="truncate"><Text color={agentColor(row.provider)}>{agent}</Text>{rest}</Text>;
        })}
      </Panel>
      <Box flexGrow={1} />
      {layout.hints && <HintLine items={fitHints(inventoryHintItems(), width)} />}
    </Box>
  );
}
