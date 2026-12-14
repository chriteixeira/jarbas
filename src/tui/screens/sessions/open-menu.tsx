import { Text, useInput } from "ink";
import type { Key } from "ink";
import type { MenuItem } from "./open-targets.js";
import { JUMP_COLOR } from "../../components/accent.js";
import { PANEL_FRAME_WIDTH, Panel } from "../../components/panel.js";
import { cellWidth, fit, printable } from "../../../text.js";
import { scrollTop } from "../../lib/window.js";
import { useLatest } from "../../hooks/use-latest.js";

export interface OpenMenuProps {
  targets: MenuItem[];
  /** Lines of content that fit (the layout decides). Fewer than the targets: the menu scrolls to keep the selection visible. */
  rows: number;
  /** Whether the titled rounded frame is drawn around the content. */
  framed: boolean;
  /** Columns of the whole menu, frame included. */
  width: number;
  /** False while the shell is busy: the menu then ignores keys. */
  active: boolean;
  /** An available target was confirmed (Enter, or its digit). */
  onPick: (target: MenuItem) => void;
  /** The menu was closed without opening anything. */
  onClose: () => void;
}

const MENU_TITLE = "Open in";

/** The row of the first target that can be used, or 0. */
function firstAvailable(targets: MenuItem[]): number {
  return Math.max(0, targets.findIndex((target) => target.available));
}

function lineText(target: MenuItem, index: number, selected: boolean): string {
  const reason = !target.available && target.reasonUnavailable !== undefined ? ` (${target.reasonUnavailable})` : "";
  return `${selected ? "> " : "  "}${index + 1} ${printable(target.label)}${printable(reason)}`;
}

/** Spaces kept between a row's text and its shortcut. */
const SHORTCUT_GAP = 2;

/**
 * The shortcut shown at the right of a row, or undefined when the row has none or the text and the
 * shortcut do not both fit with the gap between them. The row text is never cut for it.
 */
function shortcutFits(text: string, shortcut: string | undefined, width: number): string | undefined {
  if (shortcut === undefined) return undefined;
  return cellWidth(text) + SHORTCUT_GAP + cellWidth(shortcut) <= width ? shortcut : undefined;
}

/** One menu row: the text, and the shortcut dim and right-aligned when it fits. */
function Row({ target, index, selected, width }: { target: MenuItem; index: number; selected: boolean; width: number }) {
  const text = lineText(target, index, selected);
  const shortcut = shortcutFits(text, target.shortcut, width);
  return (
    <Text inverse={selected} dimColor={!target.available} color={target.id === "jump" ? JUMP_COLOR : undefined} wrap="truncate">
      {fit(text, shortcut === undefined ? width : width - cellWidth(shortcut))}
      {shortcut !== undefined && <Text dimColor>{shortcut}</Text>}
    </Text>
  );
}

/**
 * The "Open in" menu: its own keys, its own selection. Up and Down or `j` and `k` move, Enter confirms,
 * a digit picks that item directly, and Escape, `o`, or `q` closes it (it never quits Jarbas).
 * Ctrl+C is left to the shell. An unavailable target is shown dim with its reason and is never confirmed.
 * A target with a direct key in the list shows it dim at the right of its row when there is room. The jump row (first, for a session that runs) is drawn in the amber.
 */
export function OpenMenu({ targets, rows, framed, width, active, onPick, onClose }: OpenMenuProps) {
  // Handlers read `getSelected`: keys of one read arrive with no render between them (Down, then Enter, must confirm the row Down reached).
  const [selected, getSelected, setSelected] = useLatest(firstAvailable(targets));
  const inner = framed ? Math.max(0, width - PANEL_FRAME_WIDTH) : width;

  function move(index: number): void {
    setSelected(Math.max(0, Math.min(index, targets.length - 1)));
  }

  function confirm(index: number): void {
    const target = targets[index];
    if (target?.available) onPick(target);
  }

  function menuKey(input: string, key: Key): void {
    // Ctrl and Alt combinations are not menu keys (Ctrl+C is the shell's, in App). Neither is Shift+Enter,
    // the list's direct key, which some terminals report: it must not confirm a row by accident.
    if (key.ctrl || key.meta || (key.return && key.shift)) return;
    const at = getSelected();
    if (key.upArrow) move(at - 1);
    else if (key.downArrow) move(at + 1);
    else if (key.return) confirm(at);
    else if (key.escape) onClose();
    // As in the list, keys that arrive in one read (a paste) form one string and match nothing here.
    else if (input === "j") move(at + 1);
    else if (input === "k") move(at - 1);
    else if (input === "o" || input === "q") onClose();
    else if (/^[1-9]$/.test(input) && Number(input) <= targets.length) {
      move(Number(input) - 1);
      confirm(Number(input) - 1);
    }
  }

  useInput((input, key) => {
    // `isActive` only takes effect after a render, so a key that arrives in the same tick as the one
    // that made the shell busy still reaches this handler.
    if (active) menuKey(input, key);
  }, { isActive: active });

  const top = scrollTop(0, selected, rows, targets.length);
  return (
    <Panel title={MENU_TITLE} width={width} rows={rows} framed={framed}>
      {targets.slice(top, top + rows).map((target, offset) => {
        const index = top + offset;
        return <Row key={target.id} target={target} index={index} selected={index === selected} width={inner} />;
      })}
    </Panel>
  );
}
