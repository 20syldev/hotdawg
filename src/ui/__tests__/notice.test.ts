import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { messages } from "../../i18n/messages.ts";
import { stripAnsi } from "../../lib/text.ts";
import { exitLines, updateNotice } from "../notice.ts";
import { createTheme } from "../theme.ts";

const update = { latest: "1.1.0", current: "1.0.0", cols: 100 };
const COMMAND = "npm i -g hotdawg@latest";

/**
 * A theme that writes plain text, as for an output that is not a terminal.
 *
 * @returns The theme, with no escape code in what it paints
 */
function plain() {
    return createTheme({ isTTY: false } as NodeJS.WriteStream, { env: {} });
}

/**
 * A theme of a true color terminal.
 *
 * @param depth - Colors of the terminal as a bit depth, 24 for true color
 * @returns The theme, whose painter writes escape codes
 */
function colored(depth = 24) {
    const terminal = { isTTY: true, getColorDepth: () => depth } as NodeJS.WriteStream;
    return createTheme(terminal, { env: {} });
}

describe("updateNotice", () => {
    it("names both versions and the command on one line when it fits", () => {
        assert.deepEqual(updateNotice(plain(), messages("en"), update), [
            `1.1.0 is available, you have 1.0.0: ${COMMAND}`,
        ]);
    });

    it("speaks French when asked to", () => {
        const [line] = updateNotice(plain(), messages("fr"), update);
        assert.match(line!, /^La 1\.1\.0 est disponible, vous avez la 1\.0\.0 : npm i -g/);
    });

    it("puts the command on its own line when the terminal is too narrow", () => {
        const lines = updateNotice(plain(), messages("en"), { ...update, cols: 40 });
        assert.deepEqual(lines, ["1.1.0 is available, you have 1.0.0:", COMMAND]);
    });

    it("writes no escape code to a pipe, and colors on a terminal", () => {
        const pipe = updateNotice(plain(), messages("en"), update).join("");
        assert.equal(pipe.includes("\u001b"), false);
        assert.equal(
            updateNotice(colored(), messages("en"), update).join("").includes("\u001b["),
            true,
        );
    });

    it("keeps its margin on every line, unless even the sentence would not fit", () => {
        const wide = updateNotice(plain(), messages("en"), update, 9);
        assert.ok(wide[0]!.startsWith(" ".repeat(9) + "1.1.0"));
        const medium = updateNotice(plain(), messages("en"), { ...update, cols: 50 }, 9);
        assert.deepEqual(medium, [
            "         1.1.0 is available, you have 1.0.0:",
            `         ${COMMAND}`,
        ]);
        const narrow = updateNotice(plain(), messages("en"), { ...update, cols: 40 }, 9);
        assert.deepEqual(narrow, ["1.1.0 is available, you have 1.0.0:", COMMAND]);
    });
});

describe("exitLines", () => {
    it("says how the machine ended, in the language of the interface", () => {
        const moods = ["calm", "hot", "crit"] as const;
        for (const lang of ["en", "fr"] as const) {
            const msgs = messages(lang);
            for (const mood of moods) {
                assert.deepEqual(exitLines(plain(), msgs, { mood }), [
                    `hotdawg  ${msgs.cli.exit[mood]}`,
                ]);
            }
        }
        assert.equal(messages("en").cli.exit.calm, "all good, see you next time.");
        assert.equal(messages("fr").cli.exit.crit, "la pièce brûlait, le chien est resté calme.");
    });

    it("adds the update notice under the sentence, lined up with it", () => {
        const lines = exitLines(plain(), messages("en"), { mood: "calm", update });
        assert.deepEqual(lines, [
            "hotdawg  all good, see you next time.",
            `         1.1.0 is available, you have 1.0.0: ${COMMAND}`,
        ]);
    });

    it("adds nothing about an update when there is none", () => {
        const lines = exitLines(plain(), messages("en"), { mood: "hot" });
        assert.equal(lines.length, 1);
        assert.ok(!lines[0]!.includes("npm i -g"));
    });

    it("colors the sentence by mood on a terminal, and the name from 256 colors up", () => {
        const colorsOf = (mood: "calm" | "hot" | "crit") =>
            exitLines(colored(), messages("en"), { mood })[0]!;
        const calm = colorsOf("calm");
        const hot = colorsOf("hot");
        const crit = colorsOf("crit");
        assert.notEqual(calm, hot);
        assert.notEqual(hot, crit);
        assert.equal(stripAnsi(calm), "hotdawg  all good, see you next time.");

        const gradient = exitLines(colored(24), messages("en"), { mood: "calm" })[0]!;
        const flat = exitLines(colored(4), messages("en"), { mood: "calm" })[0]!;
        const escapes = (line: string) => line.split("\u001b[").length - 1;
        assert.ok(escapes(gradient) > escapes(flat));
        assert.equal(stripAnsi(flat), stripAnsi(gradient));
    });

    it("writes no escape code to a pipe", () => {
        const lines = exitLines(plain(), messages("fr"), { mood: "crit", update });
        assert.equal(lines.join("").includes("\u001b"), false);
    });
});
