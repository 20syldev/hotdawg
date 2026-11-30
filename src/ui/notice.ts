import type { Messages } from "../i18n/messages.ts";
import { width } from "../lib/text.ts";

import type { Theme } from "./theme.ts";

const UPDATE_COMMAND = "npm i -g hotdawg@latest";

/**
 * Builds the line printed once the interface is closed, when a newer version exists.
 *
 * The sentence is muted and the command stands out. When both do not fit on one line of the
 * terminal, the command goes to the next line.
 *
 * @param theme - Theme of the output, for the colors
 * @param msgs - Texts of the interface, in the language already chosen
 * @param update - The newest version, the running one and the width of the terminal in cells
 * @returns The lines to print, without trailing newline
 */
export function updateNotice(
    theme: Theme,
    msgs: Messages,
    update: { latest: string; current: string; cols: number },
): string[] {
    const sentence = msgs.cli.updateAvailable(update.latest, update.current);
    const text = theme.paint(sentence, { fg: "muted" });
    const command = theme.paint(UPDATE_COMMAND, { fg: "accent", bold: true });
    if (width(sentence) + 1 + UPDATE_COMMAND.length <= update.cols) return [`${text} ${command}`];
    return [text, command];
}
