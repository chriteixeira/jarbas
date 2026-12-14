import { Box, Text, useInput } from "ink";
import type { Key } from "ink";
import type { CatalogEntry } from "../../../catalog/catalog.js";
import type { RunningStatus } from "../../../providers/running.js";
import { visibleEntries } from "./filter.js";
import { HEADER_PARTS, PANEL_HEADER_STYLE, GAP, agentColor, longestProject, rowCells, rowParts, rowStyle, runningColor } from "../../lib/row.js";
import type { RowCells } from "../../lib/row.js";
import { moveSelection, resolveSelection } from "../../lib/selection.js";
import type { Selection } from "../../lib/selection.js";
import { fitHints, hintItems } from "../../components/hints.js";
import { HintLine } from "../../components/hint-line.js";
import { StatusLine } from "../../components/status-line.js";
import { LimitSegments } from "../../components/limit-segments.js";
import { limitWarning, shareStatusRow, widthOf } from "../../lib/limits.js";
import type { HomeLimit, LimitSegment } from "../../lib/limits.js";
import { INDENT } from "../../lib/indent.js";
import { SPINNER_FRAMES } from "../../hooks/use-spinner.js";
import { cellWidth, fit, fitStart, printable } from "../../../text.js";
import { appendTyped, deleteLast } from "./query.js";
import { DetailsContent } from "./details-box.js";
import { screenLayout } from "../../lib/layout.js";
import { OpenMenu } from "./open-menu.js";
import type { MenuItem } from "./open-targets.js";
import { PANEL_FRAME_WIDTH, Panel } from "../../components/panel.js";
import { ACCENT_COLOR } from "../../components/accent.js";
import { RowMark } from "../../components/row-mark.js";
import { hasSessionsIn, scopeLabel } from "./scope.js";
import { useLatest } from "../../hooks/use-latest.js";
import { scrollTop } from "../../lib/window.js";
import { EMPTY_TEXTS } from "./empty-texts.js";

/** The "Open in" menu while it is open. Its presence turns the list's keys off and shows the menu where the Details box would be. */
interface MenuView {
  targets: MenuItem[];
  onPick: (target: MenuItem) => void;
  onClose: () => void;
}

/** The scope the list starts in. The list keeps the current one itself and `s` switches it. */
interface ScopeView {
  /** The scope folder, as a real path. The list shows it, and its sessions, while it is scoped. */
  folder: string;
  /** True to start on the whole machine. */
  global: boolean;
}

export interface SessionListProps {
  /** Every catalog entry. The screen decides which ones to show. */
  entries: CatalogEntry[];
  /** The status of each entry that runs right now, by catalog ID (`runningByEntry`). Absent or empty: no running mark. */
  running?: ReadonlyMap<string, RunningStatus>;
  scope: ScopeView;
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
  /** What runs while the shell waits for it (the sync, an open, the decision on a running session) or beside it (the running read): drawn with a spinner on the status line, in place of `status`. */
  progress?: string;
  /**
   * The usage limits the app's store has, for each CLI that Show usage limits allows (the app decides which, as for Home). Only the windows at 80% or
   * more are shown, as a warning on the status line, at the right end of the row beside a status or a busy text, else at the left. Never an email or an organisation. Absent or none at 80%:
   * the status line as it is.
   */
  limits?: readonly HomeLimit[];
  /** True while a refresh runs (the running read): `r` is then not listed. The shell ignores it then. */
  refreshing?: boolean;
  /** False while the shell is busy (syncing, opening): the screen then ignores keys. */
  active: boolean;
  /** True while the shell is busy with work that Escape cancels (the shell owns that key then): the hints list only `esc cancel`. */
  cancel?: boolean;
  /** Present while the "Open in" menu is open. */
  menu?: MenuView;
  /** True while another screen (Home or the MCP servers) covers the list: it draws nothing and ignores keys, but keeps its state (search, selection, scope, archived toggle). */
  hidden?: boolean;
  /**
   * True while another owner has taken the keys in the same tick, before this screen has re-rendered with `menu`, `hidden`, or
   * `active` false (the shell sets a ref when it opens the "Open in" menu, goes back to Home, or starts a sync or an open). Read at the top of every key.
   */
  blocked?: () => boolean;
  onOpen: (entry: CatalogEntry) => void;
  /** `o`: the user wants the menu for this session. */
  onOpenMenu: (entry: CatalogEntry) => void;
  /** Ctrl+Enter, where the terminal reports it: open here and quit Jarbas after. */
  onOpenAndQuit: (entry: CatalogEntry) => void;
  /** Shift+Enter, where the terminal reports it: open in a new tab. */
  onOpenNewTab: (entry: CatalogEntry) => void;
  /** Escape, when there is no kept search to clear: the user wants Home. */
  onHome: () => void;
  onReload: () => void;
}

/** The line of an empty Sessions box. With no session at all it says to press `r` only while `r` syncs (`syncListed`: the hints list it). */
function emptyText(entries: CatalogEntry[], query: string, scopedFolder: string | undefined, syncListed: boolean): string {
  if (!entries.some((entry) => !entry.missing)) return syncListed ? EMPTY_TEXTS.noSessions : EMPTY_TEXTS.noSessionsNoSync;
  if (scopedFolder !== undefined && !hasSessionsIn(entries, scopedFolder)) return EMPTY_TEXTS.noneInFolder;
  if (query !== "") return EMPTY_TEXTS.noMatch;
  return EMPTY_TEXTS.allArchived;
}

const NO_LIMITS: readonly HomeLimit[] = [];

interface StatusRowProps {
  searching: boolean;
  query: string;
  progress: string | undefined;
  status: string;
  limits: readonly HomeLimit[];
  width: number;
}

/** What the status row says at the left: what runs (a spinner and its text) or the shell's status (dim), cut to `width`. */
function LeftStatus({ busy, text, width }: { busy: boolean; text: string; width: number }) {
  if (busy) return <StatusLine status={{ text, busy: true }} width={width} />;
  return <Text wrap="truncate" dimColor>{fit(text, width, false) || " "}</Text>;
}

/** The cells `StatusLine` takes for a busy text before it is cut: the indent, the spinner and its space, and the text. */
const busyCells = (text: string): number => cellWidth(INDENT) + cellWidth(`${SPINNER_FRAMES[0]} `) + cellWidth(text);

/** The text at the left and the usage warning at the right end of the same row, `left` cells for the text. The row is `width` cells and one line. */
function SharedStatus({ busy, text, left, warning, width }: { busy: boolean; text: string; left: number; warning: readonly LimitSegment[]; width: number }) {
  return (
    <Box width={width} height={1}>
      <Box width={left} flexShrink={0}><LeftStatus busy={busy} text={text} width={left} /></Box>
      <Box flexGrow={1} />
      <Box width={widthOf(warning)} flexShrink={0}><Text wrap="truncate"><LimitSegments segments={warning} /></Text></Box>
    </Box>
  );
}

/**
 * The status line, one row whatever it shows: the typed search while searching (nothing else). Else what runs (with a spinner) or the shell's status
 * (dim) at the left, and the usage warning (each share in its level's colour, the rest dim) at the right end of the same row (`shareStatusRow` says
 * how the width is shared). With neither, the warning at the left, else a blank line.
 */
function StatusRow({ searching, query, progress, status, limits, width }: StatusRowProps) {
  // Cut from the start, so the end of a long search and the cursor stay visible.
  if (searching) return <Text wrap="truncate">{`/${fitStart(`${printable(query)}_`, width - 1)}`}</Text>;
  const busy = progress !== undefined;
  const text = printable(busy ? progress : status);
  if (!busy && text === "") {
    const warning = limitWarning(limits, width);
    return <Text wrap="truncate">{warning.length > 0 ? <LimitSegments segments={warning} /> : " "}</Text>;
  }
  const { left, warning } = shareStatusRow(busy ? busyCells(text) : cellWidth(text), limits, width);
  // What runs is never dropped for the warning: every busy state shows its spinner.
  if (warning.length === 0 || (busy && left === 0)) return <LeftStatus busy={busy} text={text} width={width} />;
  if (left === 0) return <Text wrap="truncate"><LimitSegments segments={warning} /></Text>;
  return <SharedStatus busy={busy} text={text} left={left} warning={warning} width={width} />;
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

/**
 * The cells of a row, in order, with the gap between them. The selection marker comes before. A whole running mark at the end of the title is in
 * its colour (`tint`), except on the selected row, where a colour under the inverse would not read (as for the agent).
 */
function Cells({ cells, agentTint, projectDim, tint = true }: { cells: RowCells; agentTint?: string; projectDim: boolean; tint?: boolean }) {
  const mark = cells.mark;
  const title = mark === undefined ? cells.title : cells.title.slice(0, cells.title.length - mark.text.length);
  return (
    <>
      {cells.date}{GAP}<Text color={agentTint}>{cells.agent}</Text>{GAP}{title}{mark && <Text color={tint ? runningColor(mark.status) : undefined}>{mark.text}</Text>}{GAP}<Text dimColor={projectDim}>{cells.project}</Text>
    </>
  );
}

/**
 * The session list screen. It owns its selection, its scroll window, its search, and its keys.
 * Only the rows that fit are drawn, and every row is exactly one line.
 */
export function SessionList({ entries, running, scope, height, width, home, timeZone, status, progress, limits = NO_LIMITS, refreshing = false, active, cancel = false, menu, hidden = false, blocked, onOpen, onOpenMenu, onOpenAndQuit, onOpenNewTab, onHome, onReload }: SessionListProps) {
  const [searching, getSearching, setSearching] = useLatest(false);
  const [query, getQuery, setQuery] = useLatest("");
  const [showArchived, getShowArchived, setShowArchived] = useLatest(false);
  const [global, getGlobal, setGlobal] = useLatest(scope.global);
  // The selection is kept as the `Selection` the last key made (not as a row number), and the row is worked out from it against the rows
  // shown, so it still follows its session when the rows change. Handlers read the getters, so keys written in one tick all count.
  const [selection, getSelection, setSelection] = useLatest<Selection>({ index: 0 });
  const [storedTop, getStoredTop, setStoredTop] = useLatest(0);

  const folder = global ? undefined : scope.folder;
  const items = visibleEntries(entries, { query, showArchived, folder });
  const layout = screenLayout(height, menu?.targets.length);
  const listHeight = layout.rows;
  /** Columns inside the boxes. */
  const inner = layout.borders ? Math.max(0, width - PANEL_FRAME_WIDTH) : width;
  const selected = resolveSelection(selection, items.map((item) => item.id));
  const top = scrollTop(storedTop, selected, listHeight, items.length);
  const page = Math.max(1, listHeight);

  /** The rows shown, the selected row, and the window's first row, as the keys before this one left them (the same rules as the drawing above). */
  function latest(): { rows: CatalogEntry[]; at: number; first: number } {
    const rows = visibleEntries(entries, { query: getQuery(), showArchived: getShowArchived(), folder: getGlobal() ? undefined : scope.folder });
    const at = resolveSelection(getSelection(), rows.map((row) => row.id));
    return { rows, at, first: scrollTop(getStoredTop(), at, listHeight, rows.length) };
  }

  /** Selects the row `target` gives, from the selected row and the number of rows. */
  function select(target: (at: number, count: number) => number): void {
    const { rows, at, first } = latest();
    const next = moveSelection(target(at, rows.length), 0, rows.length);
    setSelection({ id: rows[next]?.id, index: next });
    setStoredTop(scrollTop(first, next, listHeight, rows.length));
  }

  /** A new search text puts the selection back on the first row. */
  function changeQuery(next: string): void {
    if (next === getQuery()) return;
    setQuery(next);
    setSelection({ index: 0 });
    setStoredTop(0);
  }

  /**
   * `s`: switches between the scope folder and the whole machine. The search and the archived toggle
   * stay. The selection stays on the same session when it is still shown, otherwise it goes to the first row.
   */
  function toggleScope(): void {
    const { rows, at } = latest();
    const current = rows[at];
    const wasGlobal = getGlobal();
    const nextFolder = wasGlobal ? scope.folder : undefined;
    const stays = current !== undefined && visibleEntries(entries, { query: getQuery(), showArchived: getShowArchived(), folder: nextFolder }).some((item) => item.id === current.id);
    if (stays) {
      setSelection({ id: current.id, index: at });
    } else {
      setSelection({ index: 0 });
      setStoredTop(0);
    }
    setGlobal(!wasGlobal);
  }

  function searchKey(input: string, key: Key): void {
    // The direct keys Ctrl+Enter and Shift+Enter belong to the list, not to the search: ignored here.
    if (key.return && (key.ctrl || key.shift)) return;
    if (key.return) setSearching(false);
    else if (key.escape) { setSearching(false); changeQuery(""); }
    else if (key.backspace || key.delete) changeQuery(deleteLast(getQuery()));
    else if (!key.ctrl && !key.meta) changeQuery(appendTyped(getQuery(), input));
  }

  /**
   * Ctrl+Enter and Shift+Enter, each with no other modifier. Terminals report them only with the kitty
   * keyboard protocol (or tmux extended keys); elsewhere they arrive as a plain Enter, which opens here.
   * Returns true when the key was one of them.
   */
  function directKey(key: Key, current: CatalogEntry | undefined): boolean {
    if (!key.return || key.meta || key.ctrl === key.shift) return false;
    if (current) (key.ctrl ? onOpenAndQuit : onOpenNewTab)(current);
    return true;
  }

  function listKey(input: string, key: Key): void {
    const { rows, at } = latest();
    const current = rows[at];
    if (directKey(key, current)) return;
    // Other Ctrl and Alt combinations are not list keys (Ctrl+C is the shell's, in App).
    if (key.ctrl || key.meta) return;
    if (key.return) { if (current) onOpen(current); }
    else if (key.escape) { if (getQuery() !== "") changeQuery(""); else onHome(); }
    // Ink delivers keys that arrive in one read (a paste, or typing faster than it reads) as one
    // string such as "jj". It equals none of the single-key commands below and is ignored on
    // purpose: pasted text must never trigger a command.
    else if (input === "j") select((from) => from + 1);
    else if (input === "k") select((from) => from - 1);
    else if (input === "g") select(() => 0);
    else if (input === "G") select((_from, count) => count - 1);
    else if (input === "o") { if (current) onOpenMenu(current); }
    else if (input === "/") setSearching(true);
    else if (input === "a") setShowArchived(!getShowArchived());
    else if (input === "s") toggleScope();
    else if (input === "r") onReload();
  }

  useInput((input, key) => {
    // `isActive` and the props only take effect after a render, so a key that arrives in the same tick as the one
    // that made the shell busy, opened the menu, or went back to Home (`blocked`), still reaches this handler.
    if (!active || menu || hidden || blocked?.()) return;
    if (key.upArrow) select((from) => from - 1);
    else if (key.downArrow) select((from) => from + 1);
    else if (key.pageUp) select((from) => from - page);
    else if (key.pageDown) select((from) => from + page);
    else if (getSearching()) searchKey(input, key);
    else listKey(input, key);
  }, { isActive: active && !menu && !hidden });

  // After every hook: the state above stays alive while another screen covers the list.
  if (hidden) return null;
  const rows = items.slice(top, top + listHeight).map((entry) => ({ entry, parts: rowParts(entry, timeZone, running?.get(entry.id)) }));
  const longest = longestProject(rows.map((row) => row.parts));
  const right = printable(borderRight(selected, items.length, showArchived, query, searching));
  const hints = hintItems({ active, menu: menu !== undefined, searching, query, showArchived, scoped: !global, selectable: items.length > 0, refreshing, cancel });
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      <Panel title="Sessions" detail={printable(scopeLabel(scope.folder, global, home))} right={right} width={width} rows={listHeight + Number(layout.header) + Number(layout.rule)} framed={layout.borders} color={ACCENT_COLOR}>
        {layout.header && <Text {...PANEL_HEADER_STYLE} wrap="truncate">{"  "}<Cells cells={rowCells(HEADER_PARTS, inner, longest)} projectDim={false} /></Text>}
        {layout.rule && <Text dimColor wrap="truncate">{"─".repeat(inner)}</Text>}
        {rows.length === 0 && listHeight > 0 && <Text dimColor wrap="truncate">{emptyText(entries, query, folder, hints.some((item) => item.keys === "r"))}</Text>}
        {rows.map(({ entry, parts }, offset) => {
          const isSelected = top + offset === selected;
          const style = rowStyle(isSelected);
          return (
            <Text key={entry.id} inverse={style.inverse} wrap="truncate">
              <RowMark selected={isSelected} /><Cells cells={rowCells(parts, inner, longest)} agentTint={isSelected ? undefined : agentColor(parts.provider)} projectDim={style.dimProject} tint={!isSelected} />
            </Text>
          );
        })}
      </Panel>
      {menu && (
        <OpenMenu targets={menu.targets} rows={layout.menuRows} framed={layout.menuFrame} width={width} active={active} onPick={menu.onPick} onClose={menu.onClose} />
      )}
      {layout.details && (
        <Panel title="Details" width={width} rows={4} framed color={ACCENT_COLOR}>
          <DetailsContent entry={items[selected]} home={home} width={inner} timeZone={timeZone} />
        </Panel>
      )}
      {layout.status && <StatusRow searching={searching} query={query} progress={progress} status={status} limits={limits} width={width} />}
      {layout.hints && <HintLine items={fitHints(hints, width)} />}
    </Box>
  );
}
