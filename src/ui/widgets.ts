import { clamp } from "../lib/format.ts";

import type { Canvas, Colors, Ink, Rect } from "./canvas.ts";
import { mix, type Rgb, type Theme } from "./theme.ts";

/**
 * Colors a ratio from green through amber to red, the way every load is drawn.
 *
 * @param colors - Palette whose ok, warn and err colors are the gradient stops
 * @param ratio - Load from 0 to 1; amber sits at 0.5
 * @returns The color for that load
 */
export function loadColor(colors: Colors, ratio: number): Rgb {
    return ratio < 0.5
        ? mix(colors.ok, colors.warn, ratio / 0.5)
        : mix(colors.warn, colors.err, (ratio - 0.5) / 0.5);
}

/**
 * Colors a ratio from cold blue through amber to red, the way temperatures are drawn.
 *
 * @param colors - Palette whose info, warn and err colors are the gradient stops
 * @param ratio - Position on the temperature scale from 0 (cold) to 1 (critical); amber sits at 0.5
 * @returns The color for that temperature
 */
export function heatColor(colors: Colors, ratio: number): Rgb {
    return ratio < 0.5
        ? mix(colors.info, colors.warn, ratio / 0.5)
        : mix(colors.warn, colors.err, (ratio - 0.5) / 0.5);
}

/**
 * Cleans a name taken from the system so it takes one cell per character.
 *
 * @param text - Process name, host name or similar
 * @returns The text with anything outside printable ASCII replaced by a question mark
 */
export function plain(text: string): string {
    return text.replace(/[^\x20-\x7e]/g, "?");
}

/**
 * Left-aligns a string in a field of a given width.
 *
 * @param text - Text to fit; the end is cut when it is longer than the field
 * @param width - Field width in cells
 * @returns The text, cut or padded with spaces on the right to exactly the width
 */
export function left(text: string, width: number): string {
    return text.length > width ? text.slice(0, width) : text.padEnd(width);
}

/**
 * Right-aligns a string in a field of a given width.
 *
 * @param text - Text to fit; the start is cut when it is longer than the field
 * @param width - Field width in cells
 * @returns The text, cut from its start or padded with spaces on the left to exactly the width
 */
export function right(text: string, width: number): string {
    return text.length > width ? text.slice(text.length - width) : text.padStart(width);
}

/**
 * Draws a horizontal gauge: a gradient of filled cells and a dotted track.
 *
 * @param canvas - Canvas written to; cells outside its grid are skipped
 * @param theme - Theme, for the glyphs
 * @param colors - Palette read for the load gradient and the dim track
 * @param x - First column
 * @param y - Row
 * @param w - Width in cells
 * @param ratio - Fill, 0 to 1; any non-zero value above 0.005 shows at least one cell
 * @param options - `segmented` for the small block style, `color` to replace the load gradient
 * @returns The column after the gauge
 */
export function gauge(
    canvas: Canvas,
    theme: Theme,
    colors: Colors,
    x: number,
    y: number,
    w: number,
    ratio: number,
    options: { segmented?: boolean; color?: (t: number) => Rgb } = {},
): number {
    const g = theme.glyphs;
    const on = options.segmented ? g.seg : g.bar;
    const off = options.segmented ? g.segOff : g.track;
    const color = options.color ?? ((t: number) => loadColor(colors, t));
    const filled = ratio > 0.005 ? Math.max(1, Math.round(clamp(ratio) * w)) : 0;
    for (let i = 0; i < w; i++) {
        if (i < filled) canvas.put(x + i, y, on, { fg: color(i / w) });
        else canvas.put(x + i, y, off, { fg: colors.dim });
    }
    return x + w;
}

/**
 * Draws a vertical bar filled by eighths of a cell, colored by height.
 *
 * @param canvas - Canvas written to; cells outside its grid are skipped
 * @param theme - Theme, for the glyphs
 * @param colors - Palette read for the load gradient and the background of the empty part
 * @param rect - Where the bar goes: its width and height in cells
 * @param ratio - Fill, 0 to 1; clamped
 * @param color - Color by height, 0 at the bottom; the load gradient by default
 */
export function vbar(
    canvas: Canvas,
    theme: Theme,
    colors: Colors,
    rect: Rect,
    ratio: number,
    color: (t: number) => Rgb = (t) => loadColor(colors, t),
): void {
    const eighths = Math.round(clamp(ratio) * rect.h * 8);
    for (let level = 0; level < rect.h; level++) {
        const fill = clamp(eighths - level * 8, 0, 8);
        const ink: Ink = { fg: color((level + 0.5) / rect.h), bg: colors.track };
        canvas.put(
            rect.x,
            rect.y + rect.h - 1 - level,
            theme.glyphs.eighths[fill]!.repeat(rect.w),
            ink,
        );
    }
}

/**
 * Draws a one-row curve, scaled between the lowest and the highest value.
 *
 * @param canvas - Canvas written to; cells outside its grid are skipped
 * @param theme - Theme, for the glyphs
 * @param colors - Palette read by the default color, the load gradient
 * @param x - First column
 * @param y - Row
 * @param values - Values, oldest first, one per cell; nothing is drawn when empty
 * @param color - Gets the raw value of a cell, not its ratio in the range, and returns its color
 */
export function sparkline(
    canvas: Canvas,
    theme: Theme,
    colors: Colors,
    x: number,
    y: number,
    values: number[],
    color: (value: number) => Rgb = (value) => loadColor(colors, value),
): void {
    if (values.length === 0) return;
    const low = Math.min(...values);
    const span = Math.max(...values) - low || 1;
    values.forEach((value, i) => {
        const level = Math.max(1, Math.round((0.12 + ((value - low) / span) * 0.88) * 8));
        canvas.put(x + i, y, theme.glyphs.eighths[level]!, { fg: color(value) });
    });
}

/**
 * Draws an area that grows up from the bottom of a band, or hangs down from its top.
 *
 * @param canvas - Canvas written to; cells outside its grid are skipped
 * @param theme - Theme, for the glyphs
 * @param rect - The band; one value goes in each column
 * @param values - Ratios 0 to 1, oldest first; the newest sits at the right edge
 * @param fg - Color of the area
 * @param direction - "up" fills from the bottom, "down" from the top
 * @param floor - Dot the foot of the band where the area is empty (no history yet, or nothing),
 *   so the area does not seem to float; off when a line is already drawn there
 */
export function area(
    canvas: Canvas,
    theme: Theme,
    rect: Rect,
    values: number[],
    fg: Rgb,
    direction: "up" | "down",
    floor = true,
): void {
    const shown = values.slice(-rect.w);
    const offset = rect.w - shown.length;
    if (floor) {
        const dim: Rgb = [
            Math.round(fg[0] * 0.4),
            Math.round(fg[1] * 0.4),
            Math.round(fg[2] * 0.4),
        ];
        const foot = direction === "up" ? rect.y + rect.h - 1 : rect.y;
        for (let i = 0; i < rect.w; i++) {
            const value = i < offset ? 0 : clamp(shown[i - offset]!);
            if (Math.round(value * rect.h * 8) === 0)
                canvas.put(rect.x + i, foot, theme.glyphs.track, { fg: dim });
        }
    }
    shown.forEach((value, i) => {
        const eighths = Math.round(clamp(value) * rect.h * 8);
        for (let level = 0; level < rect.h; level++) {
            const fill = clamp(eighths - level * 8, 0, 8);
            if (fill === 0) continue;
            if (direction === "up") {
                canvas.put(
                    rect.x + offset + i,
                    rect.y + rect.h - 1 - level,
                    theme.glyphs.eighths[fill]!,
                    { fg },
                );
            } else {
                const glyph =
                    fill >= 8
                        ? theme.glyphs.full
                        : fill >= 4
                          ? theme.glyphs.upper
                          : theme.glyphs.thin;
                canvas.put(rect.x + offset + i, rect.y + level, glyph, { fg });
            }
        }
    });
}

/**
 * Draws a thermometer: a line from cold to hot, filled up to the value, a tick at the critical level.
 *
 * @param canvas - Canvas written to; cells outside its grid are skipped
 * @param theme - Theme, for the glyphs
 * @param colors - Palette read for the heat gradient, the dim line and the tick
 * @param x - First column
 * @param y - Row
 * @param w - Width of the line in cells; the reading is written one blank cell after it
 * @param degrees - Current temperature in degrees Celsius
 * @param limits - Scale `low` and `high`, and the `crit` level that gets the tick
 */
export function thermometer(
    canvas: Canvas,
    theme: Theme,
    colors: Colors,
    x: number,
    y: number,
    w: number,
    degrees: number,
    limits = { low: 20, high: 100, crit: 90 },
): void {
    const g = theme.glyphs;
    const span = limits.high - limits.low;
    const bead = Math.min(w - 1, Math.max(0, Math.round(((degrees - limits.low) / span) * w)));
    const tick = Math.round(((limits.crit - limits.low) / span) * w);
    for (let i = 0; i < w; i++) {
        if (i <= bead) {
            canvas.put(x + i, y, g.heavy, { fg: heatColor(colors, i / w), bold: i === bead });
        } else if (i === tick)
            canvas.put(x + i, y, g.tick, { fg: mix(colors.dim, colors.err, 0.6) });
        else canvas.put(x + i, y, g.light, { fg: colors.dim });
    }
    canvas.put(x + w + 1, y, `${Math.round(degrees)} °C`, {
        fg: heatColor(colors, (degrees - limits.low) / span),
        bold: true,
    });
}

/**
 * Draws a horizontal rule, with an optional title.
 *
 * @param canvas - Canvas written to; cells outside its grid are skipped
 * @param theme - Theme, for the glyphs
 * @param colors - Palette read for the dim line and the muted title
 * @param x - First column
 * @param y - Row
 * @param w - Width in cells
 * @param title - Text shown near the left end; dropped when w is not wider than the title plus 4
 */
export function rule(
    canvas: Canvas,
    theme: Theme,
    colors: Colors,
    x: number,
    y: number,
    w: number,
    title?: string,
): void {
    canvas.put(x, y, theme.glyphs.light.repeat(Math.max(0, w)), { fg: colors.dim });
    if (title && w > title.length + 4) canvas.put(x + 2, y, ` ${title} `, { fg: colors.muted });
}

/**
 * State of the pulse trace, kept between frames so the trace scrolls instead of being redrawn.
 *
 * The offset counts the columns the trace has scrolled since the start. The amps map holds, for
 * each beat index, how tall that beat is as a ratio from 0 to 1, fixed when it first appeared.
 */
export interface PulseState {
    offset: number;
    amps: Map<number, number>;
}

/**
 * Creates a pulse that has not scrolled yet.
 *
 * @returns Fresh state
 */
export function createPulse(): PulseState {
    return { offset: 0, amps: new Map() };
}

/**
 * Gives the number of columns between two beats of the pulse; the beats come closer under load.
 *
 * @param load - Current load, 0 to 1; above 0.9 the beats speed up
 * @returns Columns between two beats, 9 when the machine is on fire and 15 otherwise
 */
export function beatPeriod(load: number): number {
    return load > 0.9 ? 9 : 15;
}

/**
 * Draws the pulse: a trace in box lines whose spikes are as tall as the load was when
 * they appeared, scrolling left, with a glowing head on the right.
 *
 * @param canvas - Canvas written to; cells outside its grid are skipped
 * @param theme - Theme, for the glyphs
 * @param colors - Palette read for the ember to pink trace and the glowing head
 * @param rect - Band for the trace; its height is at least 3
 * @param pulse - Beat heights and scroll offset kept between frames; new beats are added to it
 * @param load - Current load, 0 to 1, which sets the height of the beat entering now
 */
export function drawPulse(
    canvas: Canvas,
    theme: Theme,
    colors: Colors,
    rect: Rect,
    pulse: PulseState,
    load: number,
): void {
    const g = theme.glyphs;
    const period = beatPeriod(load);
    const base = rect.h - 2;
    const rowAt = (column: number): number => {
        const global = column + pulse.offset;
        const t = global % period;
        const beat = Math.floor(global / period);
        if (!pulse.amps.has(beat)) {
            pulse.amps.set(beat, clamp(0.25 + load * 0.75 * (0.85 + ((beat * 7) % 5) * 0.06)));
            pulse.amps.delete(beat - Math.ceil(rect.w / 6) - 8);
        }
        const amp = pulse.amps.get(beat) ?? 0.3;
        if (rect.h >= 5 && period >= 12 && t === 2) return base - 1;
        if (t === 5 || t === 7) return rect.h - 1;
        if (t === 6) return base - Math.max(1, Math.round(amp * base));
        if (rect.h >= 5 && period >= 12 && (t === 10 || t === 11)) return base - 1;
        return base;
    };
    let previous = rowAt(0);
    let last = previous;
    for (let x = 0; x < rect.w; x++) {
        const row = rowAt(x);
        const from = x === 0 ? row : previous;
        const fg = x > rect.w - 4 ? colors.glow : mix(colors.ember, colors.pink, x / rect.w);
        if (from === row) {
            canvas.put(rect.x + x, rect.y + row, g.h, { fg });
        } else {
            const rising = row < from;
            canvas.put(rect.x + x, rect.y + from, rising ? g.br : g.tr, { fg });
            canvas.put(rect.x + x, rect.y + row, rising ? g.tl : g.bl, { fg });
            for (let y = Math.min(from, row) + 1; y < Math.max(from, row); y++) {
                canvas.put(rect.x + x, rect.y + y, g.v, { fg });
            }
        }
        previous = row;
        last = row;
    }
    canvas.put(rect.x + rect.w, rect.y + last, g.dot, { fg: colors.glow, bold: true });
}
