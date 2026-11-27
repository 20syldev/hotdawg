import type { Rgb, Theme, Tone } from "./theme.ts";

/**
 * One character cell: the character and its colors.
 */
export interface Cell {
    ch: string;
    fg?: Rgb;
    bg?: Rgb;
    bold?: boolean;
}

/**
 * How a piece of text is drawn.
 */
export interface Ink {
    fg?: Rgb;
    bg?: Rgb;
    bold?: boolean;
}

/**
 * A rectangle of the screen, in cells.
 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * The colors of the theme as plain values, to pass to the drawing helpers.
 */
export type Colors = Record<Tone, Rgb>;

const TONES: Tone[] = [
    "text",
    "muted",
    "dim",
    "accent",
    "pink",
    "ok",
    "warn",
    "err",
    "info",
    "cache",
    "selBg",
    "track",
    "paper",
    "glow",
    "ember",
    "logoTopLeft",
    "logoTopRight",
    "logoBottomLeft",
    "logoBottomRight",
];

/**
 * Reads every token of a theme.
 *
 * @param theme - Theme to read
 * @returns The color of each token
 */
export function colorsOf(theme: Theme): Colors {
    return Object.fromEntries(TONES.map((tone) => [tone, theme.rgb(tone)])) as Colors;
}

/**
 * Compares two colors by value.
 *
 * @param a - First color, or undefined for the default
 * @param b - Second color, or undefined for the default
 * @returns True when both are the same color or both are default
 */
function sameColor(a: Rgb | undefined, b: Rgb | undefined): boolean {
    if (!a || !b) return a === b;
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/**
 * A grid of cells that views draw on, then turn into terminal lines. Drawing outside the
 * grid is ignored, so a view never has to check the size of the terminal.
 */
export class Canvas {
    readonly cols: number;
    readonly rows: number;
    private readonly cells: Cell[][];

    /**
     * Creates an empty canvas.
     *
     * @param cols - Width in cells
     * @param rows - Height in cells
     */
    constructor(cols: number, rows: number) {
        this.cols = cols;
        this.rows = rows;
        this.cells = Array.from({ length: rows }, () =>
            Array.from({ length: cols }, () => ({ ch: " " })),
        );
    }

    /**
     * Writes text on one row, one character per cell.
     *
     * @param x - Column of the first character
     * @param y - Row, 0 for the top; characters outside the grid are skipped
     * @param text - Text to write, one cell per code point
     * @param ink - Colors of every character, the terminal defaults when left out
     * @returns The column after the last character, to chain writes
     */
    put(x: number, y: number, text: string, ink: Ink = {}): number {
        let at = x;
        for (const ch of text) {
            if (y >= 0 && y < this.rows && at >= 0 && at < this.cols) {
                this.cells[y]![at] = { ch, ...ink };
            }
            at++;
        }
        return at;
    }

    /**
     * Writes text that stays on a row: it is cut at the edge of the rectangle.
     *
     * @param x - Column of the first character
     * @param y - Row, 0 for the top
     * @param max - Most cells to use; zero or less writes nothing
     * @param text - Text to write, cut to max code points
     * @param ink - Colors of every character, the terminal defaults when left out
     * @returns The column after the last character written
     */
    clip(x: number, y: number, max: number, text: string, ink: Ink = {}): number {
        return this.put(x, y, [...text].slice(0, Math.max(0, max)).join(""), ink);
    }

    /**
     * Sets the background of a run of cells, keeping what is written on them.
     *
     * @param x - First column
     * @param y - Row, 0 for the top
     * @param w - Number of cells; the ones outside the grid are skipped
     * @param bg - Background color to set
     */
    shade(x: number, y: number, w: number, bg: Rgb): void {
        for (let i = 0; i < w; i++) {
            const cell = this.cells[y]?.[x + i];
            if (cell) cell.bg = bg;
        }
    }

    /**
     * Turns the canvas into terminal lines, merging neighbors of the same style.
     *
     * @param theme - Theme that paints the runs
     * @returns One string per row; trailing blanks are trimmed when the theme paints nothing
     */
    lines(theme: Theme): string[] {
        return this.cells.map((row) => {
            let out = "";
            let run = "";
            let current: Cell | undefined;
            const flush = () => {
                if (!current) return;
                out += theme.paint(run, { rgb: current.fg, bgRgb: current.bg, bold: current.bold });
                run = "";
            };
            for (const cell of row) {
                const same =
                    current &&
                    sameColor(current.fg, cell.fg) &&
                    sameColor(current.bg, cell.bg) &&
                    current.bold === cell.bold;
                if (!same) {
                    flush();
                    current = cell;
                }
                run += cell.ch;
            }
            flush();
            return theme.enabled ? out : out.replace(/\s+$/, "");
        });
    }
}
