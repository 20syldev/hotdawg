import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Mood } from "../../core/state.ts";
import { ESC } from "../../lib/text.ts";
import { Canvas } from "../canvas.ts";
import { drawMascot, MASCOT_ROWS, MASCOT_WIDTH } from "../mascot.ts";
import { createTheme } from "../theme.ts";

const MOODS: Mood[] = ["calm", "hot", "crit"];
const FRAMES = 48;

// A theme as a true color terminal gets it, so the pixels keep their colors
const theme = createTheme(
    { isTTY: true, getColorDepth: () => 24 } as unknown as NodeJS.WriteStream,
    {
        env: { LANG: "en_US.UTF-8", TERM: "xterm-256color", FORCE_COLOR: "3" },
    },
);

/**
 * Draws the dog and returns its painted rows.
 *
 * @param mood - How the machine is doing
 * @param frame - Animation frame
 * @returns One painted string per text row
 */
function draw(mood: Mood, frame: number): string[] {
    const canvas = new Canvas(MASCOT_WIDTH, MASCOT_ROWS);
    drawMascot(canvas, theme, 0, 0, mood, frame);
    return canvas.lines(theme);
}

describe("drawMascot", () => {
    it("stays as tall as the pixel letters of the logo, in every mood and frame", () => {
        // The letters are five pixels tall: the lower half of the last text row must stay empty
        const lower = new RegExp(`[${theme.glyphs.lower}${theme.glyphs.full}]`);
        for (const mood of MOODS) {
            for (let frame = 0; frame < FRAMES; frame++) {
                const last = draw(mood, frame)[MASCOT_ROWS - 1]!;
                const bare = last.replace(new RegExp(String.raw`${ESC}\[[\d;]*m`, "g"), "");
                assert.doesNotMatch(bare, lower, `${mood}, frame ${frame}`);
            }
        }
    });

    it("never sticks its tongue out when hot", () => {
        // The tongue was pink, a color no other pixel of the dog has
        const pink = "240;96;128";
        for (let frame = 0; frame < FRAMES; frame++) {
            assert.ok(!draw("hot", frame).join("").includes(pink), `frame ${frame}`);
        }
    });
});
