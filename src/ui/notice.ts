import type { Mood } from "../core/state.ts";
import type { Messages } from "../i18n/messages.ts";
import { width } from "../lib/text.ts";

import { colorsOf } from "./canvas.ts";
import { wordmark } from "./logo.ts";
import type { Theme, Tone } from "./theme.ts";

const UPDATE_COMMAND = "npm i -g hotdawg@latest";

// Cells taken by the name and the two spaces that follow it, which the next lines line up under
const INDENT = "hotdawg".length + 2;

// Tone of the sentence for each mood, as in the header of the interface
const MOOD_TONES: Record<Mood, Tone> = { calm: "ok", hot: "warn", crit: "err" };

/**
 * Builds the lines that tell a newer version exists, after the interface is closed.
 *
 * The sentence is muted and the command stands out. When both do not fit on one line of the
 * terminal, the command goes to the next line.
 *
 * @param theme - Theme of the output, for the colors
 * @param msgs - Texts of the interface, in the language already chosen
 * @param update - The newest version, the running one and the width of the terminal in cells
 * @param indent - Cells of margin on the left, to line the notice up under the exit line
 * @returns The lines to print, without trailing newline
 */
export function updateNotice(
    theme: Theme,
    msgs: Messages,
    update: { latest: string; current: string; cols: number },
    indent = 0,
): string[] {
    const sentence = msgs.cli.updateAvailable(update.latest, update.current);
    const text = theme.paint(sentence, { fg: "muted" });
    const command = theme.paint(UPDATE_COMMAND, { fg: "accent", bold: true });
    const margin = " ".repeat(indent + width(sentence) <= update.cols ? indent : 0);
    if (margin.length + width(sentence) + 1 + UPDATE_COMMAND.length <= update.cols) {
        return [`${margin}${text} ${command}`];
    }
    return [`${margin}${text}`, `${margin}${command}`];
}

/**
 * Builds the lines printed when the interface is closed: the name, how the machine ended, and
 * under them the notice of a newer version when there is one.
 *
 * @param theme - Theme of the output, for the colors
 * @param msgs - Texts of the interface, in the language already chosen
 * @param ending - The last mood of the machine, and the update to announce when there is one
 * @returns The lines to print, without trailing newline
 */
export function exitLines(
    theme: Theme,
    msgs: Messages,
    ending: {
        mood: Mood;
        update?: { latest: string; current: string; cols: number };
    },
): string[] {
    const sentence = theme.paint(msgs.cli.exit[ending.mood], { fg: MOOD_TONES[ending.mood] });
    const lines = [`${wordmark(theme, colorsOf(theme))}  ${sentence}`];
    if (ending.update) lines.push(...updateNotice(theme, msgs, ending.update, INDENT));
    return lines;
}
