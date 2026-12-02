import type { Canvas, Colors } from "./canvas.ts";
import { mix, type Theme } from "./theme.ts";

const WORD = "hotdawg";

// Block font, five pixel rows per letter; two pixel rows stack in one text row
const LETTERS: Record<string, string[]> = {
    h: ["# #", "# #", "###", "# #", "# #"],
    o: ["###", "# #", "# #", "# #", "###"],
    t: ["###", " # ", " # ", " # ", " # "],
    d: ["## ", "# #", "# #", "# #", "## "],
    a: ["###", "# #", "###", "# #", "# #"],
    w: ["#   #", "#   #", "# # #", "# # #", " # # "],
    g: ["###", "#  ", "# #", "# #", "###"],
};

// Bitmap of the word, one string per pixel row, with a blank sixth row
const SHAPE: string[] = Array.from({ length: 6 }, (_, y) =>
    [...WORD]
        .map((letter) => (y < 5 ? LETTERS[letter]![y]! : " ".repeat(LETTERS[letter]![0]!.length)))
        .join(" "),
);

export const LOGO_WIDTH = SHAPE[0]!.length;
export const LOGO_ROWS = 3;

/**
 * Draws the name in pixel letters, with a gradient from the light corner to the dark one.
 *
 * @param canvas - Canvas to draw on
 * @param theme - Theme, for the glyphs
 * @param colors - Colors of the theme, of which the four logo corners are read
 * @param x - Column of the left edge
 * @param y - Row of the top edge
 */
export function drawLogo(canvas: Canvas, theme: Theme, colors: Colors, x: number, y: number): void {
    for (let row = 0; row < LOGO_ROWS; row++) {
        for (let column = 0; column < LOGO_WIDTH; column++) {
            const upper = SHAPE[row * 2]![column] === "#";
            const lower = SHAPE[row * 2 + 1]![column] === "#";
            if (!upper && !lower) continue;
            const across = column / LOGO_WIDTH;
            const fg = mix(
                mix(colors.logoTopLeft, colors.logoTopRight, across),
                mix(colors.logoBottomLeft, colors.logoBottomRight, across),
                row / (LOGO_ROWS - 1),
            );
            const glyph =
                upper && lower
                    ? theme.glyphs.full
                    : upper
                      ? theme.glyphs.upper
                      : theme.glyphs.lower;
            canvas.put(x + column, y + row, glyph, { fg });
        }
    }
}

/**
 * Writes the name across the logo colors, for the line printed when the interface closes.
 *
 * @param theme - Theme of the output; below 256 colors the word takes the accent
 * @param colors - Colors of the theme, for the gradient of the logo
 * @returns The painted word, plain when the output is not a terminal
 */
export function wordmark(theme: Theme, colors: Colors): string {
    if (!theme.enabled) return WORD;
    if (theme.depth < 8) return theme.paint(WORD, { fg: "accent", bold: true });
    return [...WORD]
        .map((char, index) => {
            const across = index / (WORD.length - 1);
            const top = mix(colors.logoTopLeft, colors.logoTopRight, across);
            const bottom = mix(colors.logoBottomLeft, colors.logoBottomRight, across);
            return theme.paint(char, { rgb: mix(top, bottom, 0.5), bold: true });
        })
        .join("");
}
