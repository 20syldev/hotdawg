import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Canvas, colorsOf } from "../canvas.ts";
import { drawWordmark, wordmark } from "../logo.ts";
import { createTheme } from "../theme.ts";

// A theme as a true color terminal gets it, so every letter keeps its own color
const theme = createTheme(
    { isTTY: true, getColorDepth: () => 24 } as unknown as NodeJS.WriteStream,
    { env: { LANG: "en_US.UTF-8", TERM: "xterm-256color", FORCE_COLOR: "3" } },
);
const colors = colorsOf(theme);

/**
 * Lists the true colors of a painted line, in order.
 *
 * @param line - Text with escape codes
 * @returns The r;g;b of every foreground, as written in the codes
 */
function foregrounds(line: string): string[] {
    return [...line.matchAll(/38;2;(\d+;\d+;\d+)/g)].map((match) => match[1]!);
}

describe("the name in the logo colors", () => {
    it("paints each letter of the exit line with its own color", () => {
        const line = wordmark(theme, colors);
        assert.equal(new Set(foregrounds(line)).size, "hotdawg".length);
    });

    it("gives the compact header the same colors as the exit line", () => {
        const canvas = new Canvas(10, 1);
        drawWordmark(canvas, colors, 1, 0);
        const header = canvas.lines(theme)[0]!;
        assert.deepEqual(foregrounds(header), foregrounds(wordmark(theme, colors)));
        assert.ok(header.includes("h"));
    });

    it("is plain when the output is not a terminal", () => {
        const pipe = createTheme({ isTTY: false } as unknown as NodeJS.WriteStream, { env: {} });
        assert.equal(wordmark(pipe, colorsOf(pipe)), "hotdawg");
    });
});
