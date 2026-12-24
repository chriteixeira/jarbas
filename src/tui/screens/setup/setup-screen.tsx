import { Box, Text, useInput } from "ink";
import type { Provider } from "../../../catalog/catalog.js";
import { FEATURES } from "../../../config/setup.js";
import type { Feature, SetupDraft } from "../../../config/setup.js";
import { statusLabel } from "../../../providers/status.js";
import { JARBAS_VERSION } from "../../../version.js";
import { ArtHeader } from "../../components/art-header.js";
import { DetailsView } from "../../components/details-view.js";
import { setupHintItems } from "../../components/hints.js";
import { INDENT } from "../../lib/indent.js";
import { EXPERIMENTAL_COLOR, NOT_FOUND_COLOR } from "../../lib/row.js";
import { ACCENT_COLOR } from "../../components/accent.js";
import { Panel } from "../../components/panel.js";
import { RowMark } from "../../components/row-mark.js";
import { ScreenFooter } from "../../components/screen-footer.js";
import { moveSelection } from "../../lib/selection.js";
import { SETUP_ITEMS, SETUP_TEXTS, isAction, settingsRows, welcomeLines } from "./setup-items.js";
import type { SettingsAction, SettingsRow, SetupItem } from "./setup-items.js";
import { setupLayout } from "./setup-layout.js";
import { useDetails } from "../../hooks/use-details.js";
import { useLatest } from "../../hooks/use-latest.js";
import { scrollTop } from "../../lib/window.js";

export interface SetupScreenProps {
  /** The boxes that are checked when the screen opens: the saved choice, sync mode, and update check, or the defaults on the first start. */
  initial: SetupDraft;
  /** The CLIs found on PATH when Jarbas started. One that is not found shows `(not found)` and can still be checked. */
  installed: ReadonlySet<Provider>;
  /**
   * True on the first start, before anything was saved: the title says so, Escape has nowhere to go, `q` quits without saving, and there is no Backup
   * part (nothing may run before the save). From Home's Settings (false) `q` does nothing.
   */
  first: boolean;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** Jarbas's version, in the header of the first start. Defaults to `JARBAS_VERSION`; tests pass one. */
  version?: string;
  /** False while the shell is busy (the save runs): the screen then ignores keys. */
  active: boolean;
  /** True while the Create or the Restore page, opened from here, is shown: the screen draws nothing and takes no key, and keeps its choices and selection for the way back. */
  hidden?: boolean;
  /** True while another owner has taken the keys in the same tick (the shell sets a ref when it leaves this screen or starts the save). Read at the top of every key. */
  blocked?: () => boolean;
  /** A failure text (a save that did not work), shown in red in the place of the description, or of the hint row when the description bar does not fit. */
  notice?: string;
  /** What the shell waits for (the save), with the spinner, in the place of the description. */
  progress?: string;
  /** Enter: save these choices. */
  onSave: (draft: SetupDraft) => void;
  /** Escape, from Home's Settings: back without saving. Never called on the first start. */
  onLeave: () => void;
  /** Enter on the Backup part's Create row: open the Create page. Never called on the first start, which has no such row. */
  onOpenCreate: () => void;
  /** Enter on the Backup part's Restore row: open the Restore page. Never called on the first start, which has no such row. */
  onOpenRestore: () => void;
  /** `q`, on the first start only: quit Jarbas, saving nothing. Ctrl+C is the shell's, in App. */
  onQuit: () => void;
}

function isChecked(item: SetupItem, draft: SetupDraft): boolean {
  switch (item.kind) {
    case "cli": return draft.clis.includes(item.provider);
    case "feature": return draft.features.includes(item.feature);
    case "sync-on-start": return draft.syncOnStart;
    case "check-updates": return draft.checkUpdates;
  }
}

function flip<T>(list: readonly T[], item: T, order: readonly T[]): T[] {
  const next = list.includes(item) ? list.filter((other) => other !== item) : [...list, item];
  return order.filter((candidate) => next.includes(candidate));
}

/** The draft after the box of `item` was toggled. The lists keep the order of the screen. */
function toggled(item: SetupItem, draft: SetupDraft, order: readonly Provider[]): SetupDraft {
  switch (item.kind) {
    case "cli": return { ...draft, clis: flip(draft.clis, item.provider, order) };
    case "feature": return { ...draft, features: flip<Feature>(draft.features, item.feature, FEATURES) };
    case "sync-on-start": return { ...draft, syncOnStart: !draft.syncOnStart };
    case "check-updates": return { ...draft, checkUpdates: !draft.checkUpdates };
  }
}

const CLI_ORDER: readonly Provider[] = SETUP_ITEMS.flatMap((item) => (item.kind === "cli" ? [item.provider] : []));

/** One row that opens a page: no checkbox, the label, and a quiet mark after it that says it opens something. */
function ActionLine({ row, selected, margin }: { row: SettingsAction; selected: boolean; margin: string }) {
  return (
    <Text wrap="truncate">
      {margin}<RowMark selected={selected} />
      <Text bold={selected}>{row.label}</Text>
      <Text dimColor>{` ${SETUP_TEXTS.opens}`}</Text>
    </Text>
  );
}

/** One option line. `margin` is the page's one-column indent, or nothing inside a panel (its own padding is the margin). */
function OptionLine({ item, checked, selected, found, margin }: { item: SetupItem; checked: boolean; selected: boolean; found: boolean; margin: string }) {
  const status = item.kind === "cli" ? statusLabel(item.provider) : "";
  return (
    <Text wrap="truncate">
      {margin}<RowMark selected={selected} />
      <Text color={checked ? ACCENT_COLOR : undefined}>{checked ? "[x]" : "[ ]"}</Text>
      <Text bold={selected}>{` ${item.label}`}</Text>
      {status !== "" && <Text color={EXPERIMENTAL_COLOR}>{`  ${status}`}</Text>}
      {!found && <Text color={NOT_FOUND_COLOR}>{`  ${SETUP_TEXTS.notFound}`}</Text>}
    </Text>
  );
}

/**
 * The Setup screen: what Jarbas may do. Two lists, the CLIs to use and the options (the features to turn on, Sync on start, and Check for updates), each in a green panel titled with its name (`CLIs`,
 * `Options`) when there is room for all, else under headings (see `setupLayout`), as one list for the keys (up, down, `j`, `k`),
 * with checkboxes (space toggles; a checked box is green). Enter saves, `?` opens the details of the focused row, and Escape (from Home) or `q` (first start) leave (see the props). Nothing is
 * written until Enter. On Settings a third part, Backup, holds two rows with no checkbox: Enter there opens the Create or the Restore page (and saves
 * nothing; Space does nothing). It is mounted fresh every time it opens from Home, so an Escape without saving shows the saved choice again next time;
 * while one of those pages is shown it stays mounted, hidden, so the choices not saved yet and the selection are there on the way back. Every line is one
 * line of the width, cut and never wrapped; on the first start it has the art header and a welcome block above the lists, and the art goes first when the
 * screen is short. The description bar is dropped before an option line is, and the details open as a popup in its place (see `setupLayout`).
 */
export function SetupScreen({ initial, installed, first, height, width, version = JARBAS_VERSION, active, hidden = false, blocked, notice, progress, onSave, onLeave, onOpenCreate, onOpenRestore, onQuit }: SetupScreenProps) {
  const rows = settingsRows(first);
  const [draft, getDraft, setDraft] = useLatest(initial);
  const [selected, getSelected, setSelected] = useLatest(0);
  const focused = rows[selected];
  const details = useDetails({ item: focused, height, keep: rows.length, now: () => rows[getSelected()] });

  function move(delta: number): void {
    setSelected(moveSelection(getSelected(), delta, rows.length));
  }

  /** Space: toggles an option's box. A row that opens a page has none, so Space does nothing there. */
  function toggle(): void {
    const row = rows[getSelected()];
    if (row && !isAction(row)) setDraft(toggled(row, getDraft(), CLI_ORDER));
  }

  /** Enter: opens the Create or the Restore page on its row, and saves on every other row. */
  function enter(): void {
    const kind = rows[getSelected()]?.kind;
    if (kind === "create") onOpenCreate();
    else if (kind === "restore") onOpenRestore();
    else onSave(getDraft());
  }

  useInput((input, key) => {
    // `isActive` and the props only take effect after a render, so a key that arrives in the same tick as the one that left this screen or
    // started the save (`blocked`) still reaches this handler. Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App).
    if (!active || hidden || blocked?.() || key.ctrl || key.meta) return;
    if (details.key(input, key)) return;
    if (key.upArrow || input === "k") move(-1);
    else if (key.downArrow || input === "j") move(1);
    else if (input === " ") toggle();
    else if (key.return && !key.shift) enter();
    else if (key.escape) { if (!first) onLeave(); }
    else if (input === "q") { if (first) onQuit(); }
  }, { isActive: active && !hidden });

  if (hidden) return null;
  if (details.geometry?.mode === "full" && focused) return <DetailsView title={focused.label} details={focused.texts.details} scroll={details.scroll} height={height} width={width} />;
  const clis = SETUP_ITEMS.filter((item) => item.kind === "cli");
  const options = SETUP_ITEMS.slice(clis.length);
  const actions = rows.slice(SETUP_ITEMS.length);
  const lists = [clis.length, options.length, ...(actions.length > 0 ? [actions.length] : [])];
  // With the popup open it takes the place of the description bar, and what is left of the height is laid out as usual: the art goes first.
  const layout = setupLayout(height - details.popupRows, width, lists, details.bar, first && details.popupRows === 0 ? { version } : undefined);
  const margin = layout.framed ? "" : INDENT;
  const line = (row: SettingsRow, index: number) => (isAction(row)
    ? <ActionLine key={index} row={row} selected={index === selected} margin={margin} />
    : <OptionLine key={index} item={row} checked={isChecked(row, draft)} selected={index === selected} found={row.kind !== "cli" || installed.has(row.provider)} margin={margin} />);
  const top = scrollTop(0, selected, layout.itemRows, rows.length);
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.art
        ? <><ArtHeader version={version} /><Text> </Text></>
        : layout.title && <Text bold wrap="truncate">{INDENT}{first ? SETUP_TEXTS.titleFirst : SETUP_TEXTS.titleSettings}</Text>}
      {welcomeLines().slice(0, layout.welcome).map((line, index) => (
        <Text key={index} bold={index === 0} wrap="truncate">{INDENT}{line}</Text>
      ))}
      {layout.gap && <Text> </Text>}
      {layout.framed
        ? (
          <>
            <Panel title={SETUP_TEXTS.clis} width={width} rows={clis.length} framed color={ACCENT_COLOR}>
              {SETUP_ITEMS.slice(0, clis.length).map((item, index) => line(item, index))}
            </Panel>
            <Panel title={SETUP_TEXTS.options} width={width} rows={options.length} framed color={ACCENT_COLOR}>
              {options.map((item, index) => line(item, clis.length + index))}
            </Panel>
            {actions.length > 0 && (
              <Panel title={SETUP_TEXTS.backup} width={width} rows={actions.length} framed color={ACCENT_COLOR}>
                {actions.map((row, index) => line(row, SETUP_ITEMS.length + index))}
              </Panel>
            )}
          </>
        )
        : layout.headings
        ? (
          <>
            <Text bold wrap="truncate">{INDENT}{SETUP_TEXTS.clis}</Text>
            {SETUP_ITEMS.slice(0, clis.length).map((item, index) => line(item, index))}
            <Text> </Text>
            <Text bold wrap="truncate">{INDENT}{SETUP_TEXTS.options}</Text>
            {options.map((item, index) => line(item, clis.length + index))}
            {actions.length > 0 && (
              <>
                <Text> </Text>
                <Text bold wrap="truncate">{INDENT}{SETUP_TEXTS.backup}</Text>
                {actions.map((row, index) => line(row, SETUP_ITEMS.length + index))}
              </>
            )}
          </>
        )
        : rows.slice(top, top + layout.itemRows).map((row, index) => line(row, top + index))}
      <Box flexGrow={1} />
      <ScreenFooter details={details} item={focused} width={width} bar={layout.bar} hints={layout.hints} items={setupHintItems(active, first, focused !== undefined && isAction(focused))} notice={notice} progress={progress} />
    </Box>
  );
}
