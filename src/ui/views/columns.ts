import { clamp } from "../../lib/format.ts";
import { fit } from "../../lib/text.ts";
import type { Canvas, Colors, Ink, Rect } from "../canvas.ts";
import type { Rgb, Theme } from "../theme.ts";
import { loadColor } from "../widgets.ts";

/**
 * A column of a table: where it starts, how wide it is and which side its text sticks to.
 * The header and every row read the same object, so a label always sits over its values.
 *
 * The x field is the first cell of the column, counted from the left edge of the table, and w
 * is its width in cells.
 */
export interface Column {
    key: string;
    label: string;
    align: "left" | "right";
    x: number;
    w: number;
}

/**
 * What a column asks for: a least width, and a most it can use when room is left.
 *
 * The rank field sets the order in which columns share the spare room, lowest first; columns
 * without a rank follow the order of the array.
 */
export interface Spec {
    key: string;
    label: string;
    align: "left" | "right";
    min: number;
    max: number;
    rank?: number;
}

// Cells before the first column: the selection mark and a space
export const INDENT = 2;

/**
 * Places columns side by side in a width, or gives up when even their least widths do not fit.
 *
 * Columns are two cells apart, one when that is the only way to fit. The room left once every
 * column has its least width goes to the columns by rank, each up to its most.
 *
 * @param specs - Columns from left to right
 * @param total - Width available to the table
 * @returns The placed columns, or undefined when they do not fit
 */
export function placeColumns(specs: Spec[], total: number): Column[] | undefined {
    for (const gap of [2, 1]) {
        const widths = specs.map((spec) => spec.min);
        let spare =
            total - INDENT - widths.reduce((sum, w) => sum + w, 0) - gap * (specs.length - 1);
        if (spare < 0) continue;
        const order = specs
            .map((spec, i) => ({ i, rank: spec.rank ?? i }))
            .sort((a, b) => a.rank - b.rank || a.i - b.i);
        for (const { i } of order) {
            const add = Math.min(spare, specs[i]!.max - specs[i]!.min);
            widths[i]! += add;
            spare -= add;
        }
        let x = INDENT;
        return specs.map((spec, i) => {
            const column: Column = {
                key: spec.key,
                label: spec.label,
                align: spec.align,
                x,
                w: widths[i]!,
            };
            x += widths[i]! + gap;
            return column;
        });
    }
    return undefined;
}

/**
 * Writes a text in a column: cut with an ellipsis or padded, so it fills the column exactly.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Where the table sits
 * @param y - Row of the canvas, counted from its top
 * @param column - Column to write in
 * @param text - Plain text, one cell per character
 * @param ink - Foreground, background and style of the text
 * @param ellipsis - Ending of a cut text, the glyph of the theme
 */
export function putCell(
    canvas: Canvas,
    rect: Rect,
    y: number,
    column: Column,
    text: string,
    ink: Ink,
    ellipsis: string,
): void {
    canvas.put(rect.x + column.x, y, fit(text, column.w, column.align, ellipsis), ink);
}

/**
 * Writes the labels of the columns on a row, each at the place and side of its values.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Where the table sits
 * @param y - Row of the header
 * @param columns - Columns of the table
 * @param inks - Colors of a label: `base` for all, `mark` for the one named by `marked`
 * @param ellipsis - Ending of a cut label, the glyph of the theme
 * @param marked - Key of the column the table is sorted by, if any
 */
export function putHeader(
    canvas: Canvas,
    rect: Rect,
    y: number,
    columns: Column[],
    inks: { base: Ink; mark: Ink },
    ellipsis: string,
    marked?: string,
): void {
    for (const column of columns) {
        if (!column.label) continue;
        const ink = column.key === marked ? inks.mark : inks.base;
        putCell(canvas, rect, y, column, column.label, ink, ellipsis);
    }
}

/**
 * Draws a gauge in a column: filled cells colored from green to red, then a dotted track.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Where the table sits
 * @param y - Row of the canvas, counted from its top
 * @param column - Column that holds the gauge
 * @param ratio - Fill, 0 to 1
 * @param look - Theme and colors, and the background of a selected row
 * @param atLeastOne - Whether a value above zero shows at least one cell
 */
export function putBar(
    canvas: Canvas,
    rect: Rect,
    y: number,
    column: Column,
    ratio: number,
    look: { theme: Theme; colors: Colors; bg?: Rgb },
    atLeastOne = false,
): void {
    const { theme, colors, bg } = look;
    const rounded = Math.round(clamp(ratio) * column.w);
    const filled = atLeastOne && ratio > 0.005 ? Math.max(1, rounded) : rounded;
    for (let k = 0; k < column.w; k++) {
        const on = k < filled;
        canvas.put(rect.x + column.x + k, y, on ? theme.glyphs.bar : theme.glyphs.track, {
            fg: on ? loadColor(colors, k / column.w) : colors.dim,
            bg,
        });
    }
}
