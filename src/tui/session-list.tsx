import { useState } from "react";
import { Box, Text, useInput } from "ink";
import type { Key } from "ink";
import type { CatalogEntry } from "../catalog/catalog.js";
import { visibleEntries } from "./filter.js";
import { HEADER_PARTS, HEADER_STYLE, GAP, agentColor, longestProject, rowCells, rowParts, rowStyle } from "./row.js";
import type { RowCells } from "./row.js";
import { moveSelection, resolveSelection } from "./selection.js";
import type { Selection } from "./selection.js";
import { fitHints, hintItems } from "./hints.js";
import { HintLine } from "./hint-line.js";
import { appendTyped, deleteLast, printable } from "./text.js";
import { DetailsContent } from "./details-box.js";
import { screenLayout } from "./layout.js";
import { PANEL_FRAME_WIDTH, Panel } from "./panel.js";
import { scrollTop } from "./window.js";

export interface SessionListProps {
  /** Every catalog entry. The screen decides which ones to show. */
  entries: CatalogEntry[];
  /** Rows the whole screen may use: the Sessions and Details boxes, the status line, and the key hints. */
  height: number;
  /** Columns of the terminal. The boxes take the full width and the rows are cut and padded to fit inside. */
  width: number;
  /** Home directory, shown as `~` in the Details box. Injected by the CLI. */
  home: string;
  /** Time zone of the date column. Defaults to the system zone; tests pass one. */
  timeZone?: string;
  /** One line from the shell: a sync notice or the result of the last open. */
  status: string;
  /** False while the shell is busy (syncing, opening): the screen then ignores keys. */
  active: boolean;
  onOpen: (entry: CatalogEntry) => void;
  onReload: () => void;
  onQuit: () => void;
}

function emptyText(entries: CatalogEntry[], query: string): string {
  if (!entries.some((entry) => !entry.missing)) return "No sessions. Quit and run `mirante sync` to find them.";
  if (query !== "") return "No session matches the search.";
  return "No sessions to show. Press a to show archived ones.";
}

/**
 * The text at the right of the Sessions box's top border: the kept search, the archived toggle,
 * then the position. The position comes last, so it is what stays when the border is narrow.
 */
function borderRight(selected: number, count: number, showArchived: boolean, query: string, searching: boolean): string {
  const position = count === 0 ? "0/0" : `${selected + 1}/${count}`;
  const filter = query !== "" && !searching ? `search: ${query}` : "";
  return [filter, showArchived ? "archived shown" : "", position].filter((part) => part !== "").join("  ");
}

/** The cells of a row, in order, with the gap between them. The selection marker comes before. */
function Cells({ cells, agentTint, projectDim }: { cells: RowCells; agentTint?: string; projectDim: boolean }) {
  return (
    <>
      {cells.date}{GAP}<Text color={agentTint}>{cells.agent}</Text>{GAP}{cells.title}{GAP}<Text dimColor={projectDim}>{cells.project}</Text>
    </>
  );
}

/**
 * The session list screen. It owns its selection, its scroll window, its search, and its keys.
 * Only the rows that fit are drawn, and every row is exactly one line.
 */
export function SessionList({ entries, height, width, home, timeZone, status, active, onOpen, onReload, onQuit }: SessionListProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [selection, setSelection] = useState<Selection>({ index: 0 });
  const [storedTop, setStoredTop] = useState(0);

  const items = visibleEntries(entries, { query, showArchived });
  const layout = screenLayout(height);
  const listHeight = layout.rows;
  /** Columns inside the boxes. */
  const inner = layout.borders ? Math.max(0, width - PANEL_FRAME_WIDTH) : width;
  const selected = resolveSelection(selection, items.map((item) => item.id));
  const top = scrollTop(storedTop, selected, listHeight, items.length);
  const page = Math.max(1, listHeight);

  function select(index: number): void {
    const next = moveSelection(index, 0, items.length);
    setSelection({ id: items[next]?.id, index: next });
    setStoredTop(scrollTop(top, next, listHeight, items.length));
  }

  /** A new search text puts the selection back on the first row. */
  function changeQuery(next: string): void {
    if (next === query) return;
    setQuery(next);
    setSelection({ index: 0 });
    setStoredTop(0);
  }

  function searchKey(input: string, key: Key): void {
    if (key.return) setSearching(false);
    else if (key.escape) { setSearching(false); changeQuery(""); }
    else if (key.backspace || key.delete) changeQuery(deleteLast(query));
    else if (!key.ctrl && !key.meta) changeQuery(appendTyped(query, input));
  }

  function listKey(input: string, key: Key): void {
    // Ctrl and Alt combinations are not list keys (Ctrl+C is the shell's, in App).
    if (key.ctrl || key.meta) return;
    const current = items[selected];
    if (key.return) { if (current) onOpen(current); }
    else if (key.escape) changeQuery("");
    // Ink delivers keys that arrive in one read (a paste, or typing faster than it reads) as one
    // string such as "jj". It equals none of the single-key commands below and is ignored on
    // purpose: pasted text must never trigger a command.
    else if (input === "j") select(selected + 1);
    else if (input === "k") select(selected - 1);
    else if (input === "g") select(0);
    else if (input === "G") select(items.length - 1);
    else if (input === "/") setSearching(true);
    else if (input === "a") setShowArchived((shown) => !shown);
    else if (input === "r") onReload();
    else if (input === "q") onQuit();
  }

  useInput((input, key) => {
    // `isActive` only takes effect after a render, so a key that arrives in the same tick as the one
    // that made the shell busy still reaches this handler.
    if (!active) return;
    if (key.upArrow) select(selected - 1);
    else if (key.downArrow) select(selected + 1);
    else if (key.pageUp) select(selected - page);
    else if (key.pageDown) select(selected + page);
    else if (searching) searchKey(input, key);
    else listKey(input, key);
  }, { isActive: active });

  const rows = items.slice(top, top + listHeight).map((entry) => ({ entry, parts: rowParts(entry, timeZone) }));
  const longest = longestProject(rows.map((row) => row.parts));
  const right = printable(borderRight(selected, items.length, showArchived, query, searching));
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      <Panel title="Sessions" right={right} width={width} rows={listHeight + Number(layout.header) + Number(layout.rule)} framed={layout.borders}>
        {layout.header && <Text bold={HEADER_STYLE.bold} color={HEADER_STYLE.color} wrap="truncate">{"  "}<Cells cells={rowCells(HEADER_PARTS, inner, longest)} projectDim={false} /></Text>}
        {layout.rule && <Text dimColor wrap="truncate">{"─".repeat(inner)}</Text>}
        {rows.length === 0 && listHeight > 0 && <Text dimColor wrap="truncate">{emptyText(entries, query)}</Text>}
        {rows.map(({ entry, parts }, offset) => {
          const isSelected = top + offset === selected;
          const style = rowStyle(isSelected);
          return (
            <Text key={entry.id} inverse={style.inverse} wrap="truncate">
              {isSelected ? "> " : "  "}<Cells cells={rowCells(parts, inner, longest)} agentTint={isSelected ? undefined : agentColor(parts.provider)} projectDim={style.dimProject} />
            </Text>
          );
        })}
      </Panel>
      {layout.details && (
        <Panel title="Details" width={width} rows={4} framed>
          <DetailsContent entry={items[selected]} home={home} width={inner} timeZone={timeZone} />
        </Panel>
      )}
      {layout.status && <Text wrap="truncate" dimColor={!searching}>{searching ? `/${printable(query)}_` : printable(status) || " "}</Text>}
      {layout.hints && <HintLine items={fitHints(hintItems({ active, searching, query, showArchived }), width)} />}
    </Box>
  );
}
