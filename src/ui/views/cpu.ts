import { clamp, decimal, percent } from "../../lib/format.ts";
import type { Canvas, Rect } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { area, gauge, left, loadColor, thermometer, vbar } from "../widgets.ts";

import { drawCores } from "./cores.ts";

// Narrowest and widest column of the vertical bars
const MIN_COLUMN = 3;
const MAX_COLUMN = 6;

// A tile (one core with its load and history) is at least this wide and tall, and at most this tall
const TILE_MIN_WIDTH = 20;
const TILE_MIN_HEIGHT = 4;
const TILE_MAX_WIDTH = 60;
const TILE_MAX_HEIGHT = 18;

// A history is drawn up to its own peak, but never zoomed past this share of the core
const MIN_SCALE = 0.25;
const TILE_GAP = 2;

/**
 * Draws the cores as a grid of tiles, each with the core number, its load and its history.
 *
 * @param canvas - Canvas to draw on
 * @param ctx - Theme, colors, curves and the snapshot read for the load of each core
 * @param body - Where the grid goes
 * @returns False when the tiles would not fit, and nothing was drawn
 */
function drawTiles(canvas: Canvas, ctx: Ctx, body: Rect): boolean {
    const { theme, colors, snap } = ctx;
    const count = snap.cores.length;

    // Wide layouts only win when the tiles are tall enough
    let best: { columns: number; width: number; height: number; room: number } | undefined;
    for (let rows = 1; rows <= count; rows++) {
        const columns = Math.ceil(count / rows);
        const width = Math.floor((body.w - TILE_GAP * (columns - 1)) / columns);
        const height = Math.min(TILE_MAX_HEIGHT, Math.floor((body.h - (rows - 1)) / rows));
        if (width < TILE_MIN_WIDTH || height < TILE_MIN_HEIGHT) continue;
        const room = Math.min(width, TILE_MAX_WIDTH) * height;
        if (!best || room > best.room) best = { columns, width, height, room };
    }
    if (best) {
        const { columns, height } = best;
        const width = Math.min(best.width, TILE_MAX_WIDTH);
        const used = width * columns + TILE_GAP * (columns - 1);
        const start = body.x + Math.floor((body.w - used) / 2);
        snap.cores.forEach((load, i) => {
            const x = start + (i % columns) * (width + TILE_GAP);
            const y = body.y + Math.floor(i / columns) * (height + 1);
            const color = loadColor(colors, load);
            canvas.put(x, y, `${theme.glyphs.dot} ${i}`, { fg: color });
            const value = `${percent(load)}%`;
            canvas.put(x + width - value.length, y, value, { fg: color, bold: load > 0.6 });
            const history = ctx.curves.cores[i]?.tail(width) ?? [];
            const scale = Math.max(MIN_SCALE, ...history);
            const peak = `max ${percent(scale)}%`;
            canvas.put(x + width - value.length - peak.length - 2, y, peak, { fg: colors.dim });

            const missing = width - history.length;
            const base = y + height - 1;
            canvas.put(x, base, theme.glyphs.track.repeat(missing), { fg: colors.dim });
            canvas.put(x + missing, base, theme.glyphs.light.repeat(width - missing), {
                fg: colors.dim,
            });
            area(
                canvas,
                theme,
                { x, y: y + 1, w: width, h: height - 2 },
                history.map((v) => v / scale),
                color,
                "up",
                false,
            );
        });
        return true;
    }
    return false;
}

/**
 * Draws the CPU tab: the model, one vertical bar per core, then frequency and temperature.
 * With more cores than the width can hold as bars, the cores are listed as gauges instead.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen; the last two rows hold the frequency and temperature footer
 * @param ctx - Theme, colors, messages, curves and the snapshot read for model, cores, load and frequency
 */
export function drawCpu(canvas: Canvas, rect: Rect, ctx: Ctx): void {
    const { theme, colors, snap, msgs, lang } = ctx;
    const count = snap.cores.length;
    canvas.put(rect.x, rect.y, snap.model.slice(0, Math.max(0, rect.w - 34)), { bold: true });
    const info = `${msgs.labels.cores_n(count)}${snap.ghz ? ` · ${decimal(snap.ghz, lang)} GHz` : ""}`;
    canvas.put(rect.x + Math.min(snap.model.length, rect.w - 34) + 2, rect.y, info, {
        fg: colors.muted,
    });
    const loads = `${msgs.labels.load} ${snap.load.map((v) => decimal(v, lang, 2)).join("  ")}`;
    canvas.put(rect.x + rect.w - loads.length, rect.y, loads, { fg: colors.muted });

    const footer = 2;
    const body = { x: rect.x, y: rect.y + 2, w: rect.w, h: Math.max(0, rect.h - 2 - footer) };
    const column = Math.floor(rect.w / Math.max(1, count));
    if (drawTiles(canvas, ctx, body)) {
        // The tiles took the room
    } else if (column >= MIN_COLUMN && body.h >= 4) {
        const width = Math.min(MAX_COLUMN, column);
        const barWidth = Math.max(1, width - 1);
        const used = width * count;
        const start = rect.x + Math.floor((rect.w - used) / 2);
        const height = Math.max(3, Math.min(16, body.h - 2));
        snap.cores.forEach((load, i) => {
            const x = start + i * width;
            vbar(canvas, theme, colors, { x, y: body.y, w: barWidth, h: height }, load);
            if (width >= 4)
                canvas.put(x, body.y + height, left(String(i), barWidth), { fg: colors.dim });
            canvas.put(x, body.y + height + 1, left(percent(load), Math.max(barWidth, 2)), {
                fg: load > 0.6 ? loadColor(colors, load) : colors.muted,
                bold: load > 0.6,
            });
        });
    } else {
        drawCores(canvas, ctx, body);
    }

    const bottom = rect.y + rect.h - 1;
    if (rect.h >= 6) {
        let at = canvas.put(rect.x, bottom, `${msgs.labels.freq} `, { fg: colors.muted });
        if (snap.ghz !== undefined) {
            at = gauge(canvas, theme, colors, at, bottom, 16, clamp((snap.ghz - 1) / 4.1), {
                segmented: true,
            });
            at = canvas.put(at + 1, bottom, `${decimal(snap.ghz, lang)} GHz`, {});
        }
        if (snap.temp !== undefined) {
            const x = Math.max(at + 4, rect.x + 40);
            canvas.put(x, bottom, `${msgs.labels.temp.toLowerCase()} `, { fg: colors.muted });
            thermometer(
                canvas,
                theme,
                colors,
                x + 5,
                bottom,
                Math.max(8, Math.min(22, rect.x + rect.w - x - 13)),
                snap.temp,
            );
        }
    }
}
