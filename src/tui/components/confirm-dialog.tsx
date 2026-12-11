import { Box, Text, useInput } from "ink";
import { INDENT } from "../lib/indent.js";
import { FAILURE_COLOR } from "../lib/row.js";
import { useLatest } from "../hooks/use-latest.js";
import { moveSelection } from "../lib/selection.js";
import { Card } from "./card.js";
import { confirmLayout } from "./confirm-layout.js";
import { HintLine } from "./hint-line.js";
import { confirmHintItems, fitHints } from "./hints.js";
import { Options } from "./options.js";
import { StatusLine } from "./status-line.js";
import type { OptionItem } from "./options.js";

/** One choice of the dialog: what `onChoose` gets, the label, and the key that chooses it at once (`y` for Yes), if any. */
export interface DialogOption extends OptionItem {
  key?: string;
}

export interface ConfirmDialogProps {
  /** The page's title line, drawn as the page draws it. */
  title: string;
  /** The bold line at the top of the card. */
  heading: string;
  /** The explanation under the heading, one string per line, already broken to fit the card (at most 66 characters). */
  lines: readonly string[];
  /** The question above the options. */
  question: string;
  /** The choices, left to right. The first is selected when the dialog opens, unless `initial` says otherwise. */
  options: readonly DialogOption[];
  /** The index of the option selected when the dialog opens (default 0, the first). A question whose safe answer is not the first passes it. */
  initial?: number;
  /** A failure text, shown in red in the card under the options. */
  notice?: string;
  /**
   * What the shell waits for (a save, or the sync after it), with the spinner, on the line above the hints. It takes the row the layout keeps for
   * the notice (the two never show at once), so the page keeps its height.
   */
  progress?: string;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** False while the shell is busy: the dialog then ignores keys and the hint line says only `ctrl+c quit`. */
  active: boolean;
  /** True while another owner has taken the keys in the same tick. Read at the top of every key. */
  blocked?: () => boolean;
  /** An option was chosen: Enter on the selected one, or its own key. */
  onChoose: (id: string) => void;
  /** Escape: back to Home, or wherever the page came from. */
  onBack: () => void;
  /** The word the hint line gives Escape (default `home`). */
  backLabel?: string;
}

/**
 * A page that asks one question in place of its content: the page's title line, a card with a heading, a few explanation lines, the question, a
 * row of options and a failure notice if there is one, and the key hints at the bottom. Left and Right (or `h`, `l`) move the selection and stop at the ends,
 * Tab moves to the next option and wraps (Shift+Tab to the previous), Enter chooses the selected option, an option's own key chooses it
 * at once, and Escape goes back. Every other key does nothing (`q` included: Jarbas quits only on Home, and Ctrl+C is the shell's, in App).
 * The selection is a `useLatest` value, so Right then Enter in one tick chooses the second option. Every line is one line of the width, cut and never wrapped.
 * It knows nothing of features or of the setup.
 */
export function ConfirmDialog({ title, heading, lines, question, options, initial = 0, notice, progress, height, width, active, blocked, onChoose, onBack, backLabel }: ConfirmDialogProps) {
  const [selected, getSelected, setSelected] = useLatest(initial);

  function choose(option: DialogOption | undefined): void {
    if (option) onChoose(option.id);
  }

  useInput((input, key) => {
    // The props only take effect after a render, so a key that arrives in the same tick as the one that left this screen or started the save
    // (`blocked`) still reaches this handler. Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App).
    if (!active || blocked?.() || key.ctrl || key.meta) return;
    if (key.leftArrow || input === "h") setSelected(moveSelection(getSelected(), -1, options.length));
    else if (key.rightArrow || input === "l") setSelected(moveSelection(getSelected(), 1, options.length));
    else if (key.tab) setSelected((getSelected() + (key.shift ? options.length - 1 : 1)) % options.length);
    else if (key.return && !key.shift) choose(options[getSelected()]);
    else if (key.escape) onBack();
    else if (input !== "") choose(options.find((option) => option.key === input));
  }, { isActive: active });

  // The progress takes the notice's row: out of the card, directly above the hints, where the status line of the other screens is.
  const layout = confirmLayout(height, width, { explanation: lines.length, notice: notice !== undefined || progress !== undefined });
  const inCardNotice = layout.notice && progress === undefined;
  const marked = Math.min(selected, Math.max(0, options.length - 1));
  const inCard = layout.question || layout.options || layout.heading || layout.explanation > 0;
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.title && <Text bold wrap="truncate">{INDENT}{title}</Text>}
      {layout.titleGap && <Text> </Text>}
      {inCard && (
        <Card width={layout.cardWidth} heading={layout.heading ? heading : undefined} framed={layout.framed}>
          {layout.headingGap && <Text> </Text>}
          {lines.slice(0, layout.explanation).map((line, index) => <Text key={index} wrap="truncate">{line}</Text>)}
          {layout.explanationGap && <Text> </Text>}
          {layout.question && <Text wrap="truncate">{question}</Text>}
          {layout.optionsGap && <Text> </Text>}
          {layout.options && <Options options={options} selected={marked} />}
          {inCardNotice && <Text color={FAILURE_COLOR} wrap="truncate">{notice}</Text>}
        </Card>
      )}
      <Box flexGrow={1} />
      {layout.notice && progress !== undefined && <StatusLine status={{ text: progress, busy: true }} width={width} />}
      {layout.hints && <HintLine items={fitHints(confirmHintItems(active, backLabel), width)} />}
    </Box>
  );
}
