import { clamp, decimal, formatRate, formatSize, percent } from "../../lib/format.ts";
import type { Canvas, Rect } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import type { Rgb } from "../theme.ts";
import {
    area,
    drawPulse,
    gauge,
    heatColor,
    left,
    loadColor,
    plain,
    right,
    rule,
    sparkline,
    thermometer,
    vbar,
} from "../widgets.ts";

import { drawCores } from "./cores.ts";

// Width of the right column of the overview and the gap that holds its divider
const SIDE_WIDTH = 28;
const SIDE_GAP = 3;
const WIDE = 88;

// Width of a column of the console, and the label that sits over it
const CONSOLE_COLUMN = 5;
const CONSOLE_BAR = 4;

/**
 * Draws the console: one vertical bar per resource, labelled over the bar and valued under it.
 *
 * @param canvas - Canvas to draw on
 * @param ctx - Theme, colors, messages, and the snapshot read for memory, swap, disk, temperature and GPU
 * @param x - Left column
 * @param y - Top row of the labels
 * @param height - Height of the bars
 */
function drawConsole(canvas: Canvas, ctx: Ctx, x: number, y: number, height: number): void {
    const { theme, colors, snap, msgs } = ctx;
    const memory = snap.memory;
    const gauges: { label: string; ratio: number; value: string; color?: (t: number) => Rgb }[] = [
        {
            label: msgs.labels.ram,
            ratio: memory.total ? memory.used / memory.total : 0,
            value: formatSize(memory.used, ctx.lang).replace(/ \w+$/, (unit) => unit.trim()),
        },
        {
            label: msgs.labels.swap,
            ratio: memory.swapTotal ? memory.swapUsed / memory.swapTotal : 0,
            value: formatSize(memory.swapUsed, ctx.lang).replace(/ \w+$/, (unit) => unit.trim()),
        },
    ];
    const main = snap.mounts[0];
    if (main)
        gauges.push({
            label: msgs.labels.disk,
            ratio: main.used / main.total,
            value: `${percent(main.used / main.total)}%`,
        });
    if (snap.temp !== undefined) {
        gauges.push({
            label: msgs.labels.temp,
            ratio: clamp((snap.temp - 20) / 80),
            value: `${snap.temp}°`,
            color: (t) => heatColor(colors, t),
        });
    }
    if (snap.gpu !== undefined)
        gauges.push({ label: msgs.labels.gpu, ratio: snap.gpu, value: `${percent(snap.gpu)}%` });

    gauges.forEach((item, i) => {
        const column = x + i * CONSOLE_COLUMN + i;
        canvas.put(column, y, left(item.label, CONSOLE_BAR), { fg: colors.accent, bold: true });
        vbar(
            canvas,
            theme,
            colors,
            { x: column, y: y + 1, w: CONSOLE_BAR, h: height },
            item.ratio,
            item.color,
        );
        const color = item.color ? item.color(item.ratio) : loadColor(colors, item.ratio);
        canvas.put(column, y + 1 + height, left(item.value, CONSOLE_BAR + 1), {
            fg: color,
            bold: true,
        });
    });
}

/**
 * Draws the network summary: the receive curve over the send curve, with the rates.
 *
 * @param canvas - Canvas to draw on
 * @param ctx - Theme, colors, curves and the snapshot read for the receive and send rates
 * @param rect - Two rows tall, one for the receive curve and one for the send curve
 */
function drawNetwork(canvas: Canvas, ctx: Ctx, rect: Rect): void {
    const { theme, colors, curves, snap, lang } = ctx;
    const curve = Math.max(4, rect.w - 12);
    const peakDown = Math.max(curves.down.peak(), 100 * 1024);
    const peakUp = Math.max(curves.up.peak(), 20 * 1024);
    area(
        canvas,
        theme,
        { x: rect.x, y: rect.y, w: curve, h: 1 },
        curves.down.tail(curve).map((v) => v / peakDown),
        colors.info,
        "up",
    );
    area(
        canvas,
        theme,
        { x: rect.x, y: rect.y + 1, w: curve, h: 1 },
        curves.up.tail(curve).map((v) => v / peakUp),
        colors.pink,
        "down",
    );
    canvas.put(rect.x + curve + 1, rect.y, `${theme.glyphs.down} ${formatRate(snap.down, lang)}`, {
        fg: colors.info,
        bold: true,
    });
    canvas.put(rect.x + curve + 1, rect.y + 1, `${theme.glyphs.up} ${formatRate(snap.up, lang)}`, {
        fg: colors.pink,
        bold: true,
    });
}

/**
 * Draws a short summary under the cores: memory, temperature, the load history and the
 * main disk, as many lines as there is room for.
 *
 * @param canvas - Canvas to draw on
 * @param ctx - Theme, colors, messages, curves and the snapshot read for memory, temperature and disk
 * @param rect - Where the summary goes: a rule, then its lines, cut when the height is short
 */
function drawSummary(canvas: Canvas, ctx: Ctx, rect: Rect): void {
    const { theme, colors, snap, msgs, lang } = ctx;
    const memory = snap.memory;
    const lines: ((y: number) => void)[] = [
        (y) => {
            let at = canvas.put(rect.x, y, `${msgs.labels.ram}  `, { fg: colors.muted });
            at = gauge(
                canvas,
                theme,
                colors,
                at,
                y,
                16,
                memory.total ? memory.used / memory.total : 0,
                { segmented: true },
            );
            canvas.put(
                at + 1,
                y,
                `${formatSize(memory.used, lang)} / ${formatSize(memory.total, lang)}`,
                {},
            );
        },
    ];
    if (snap.temp !== undefined) {
        lines.push((y) => {
            canvas.put(rect.x, y, `${msgs.labels.temp}`, { fg: colors.muted });
            thermometer(
                canvas,
                theme,
                colors,
                rect.x + 5,
                y,
                Math.max(8, Math.min(30, rect.w - 18)),
                snap.temp!,
            );
        });
    }
    lines.push((y) => {
        canvas.put(rect.x, y, `${msgs.labels.historic}`, { fg: colors.muted });
        sparkline(
            canvas,
            theme,
            colors,
            rect.x + 11,
            y,
            ctx.curves.cpu.tail(Math.max(10, Math.min(60, rect.w - 20))),
        );
    });
    const main = snap.mounts[0];
    if (main) {
        lines.push((y) => {
            let at = canvas.put(rect.x, y, `${msgs.labels.disk} `, { fg: colors.muted });
            at = gauge(canvas, theme, colors, at, y, 16, main.used / main.total, {
                segmented: true,
            });
            canvas.put(
                at + 1,
                y,
                `${formatSize(main.used, lang)} / ${formatSize(main.total, lang)}  ${plain(main.path)}`,
                {},
            );
        });
    }
    rule(canvas, theme, colors, rect.x, rect.y, rect.w);
    lines.slice(0, rect.h - 1).forEach((draw, i) => draw(rect.y + 1 + i));
}

// Rows the curves band needs under the cores, and the tallest it grows
const BAND_MIN = 3;
const BAND_MAX = 20;

/**
 * Counts the rows left under the cores and the summary, which the curves band can take.
 *
 * @param height - Rows of the body
 * @param pulse - Rows of the pulse, 0 when it is not drawn
 * @param cores - Number of cores; at most 8 are counted, as many rows as the cores block takes
 * @returns Rows left, 0 or more
 */
function spareRows(height: number, pulse: number, cores: number): number {
    const rows = height - (pulse > 0 ? pulse + 1 : 0);
    const wanted = Math.min(8, cores);
    const afterCores = rows - 1 - wanted;
    const summary = afterCores >= 3 ? Math.min(4, afterCores - 1) : 0;
    const coreRows = Math.max(0, Math.min(wanted, rows - 1 - (summary > 0 ? summary + 1 : 0)));
    const used = (pulse > 0 ? pulse + 1 : 0) + 1 + coreRows + (summary > 0 ? summary + 1 : 0);
    return Math.max(0, height - used - 1);
}

/**
 * Draws the overview: the pulse, the cores, and, when the terminal is wide enough, a side
 * column with the console, the network, the battery and the three biggest processes. What
 * does not fit is left out, the least important first.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen; the side column needs a width of 88 or more
 * @param ctx - Theme, colors, messages, curves, pulse state, processes and the whole snapshot
 */
export function drawOverview(canvas: Canvas, rect: Rect, ctx: Ctx): void {
    const { theme, colors, snap, msgs, lang } = ctx;
    const wide = rect.w >= WIDE;
    const leftWidth = wide ? rect.w - SIDE_WIDTH - SIDE_GAP : rect.w;
    let y = rect.y;
    let rows = rect.h;

    let pulseHeight = rows >= 18 ? 5 : rows >= 12 ? 3 : 0;

    // Too few rows would be left for the curves band, so the pulse takes them
    if (pulseHeight === 5) {
        const left = spareRows(rect.h, pulseHeight, snap.cores.length);
        if (left > 0 && left < BAND_MIN) pulseHeight += left;
    }
    if (pulseHeight > 0) {
        const traceWidth = Math.max(12, leftWidth - 22);
        drawPulse(
            canvas,
            theme,
            colors,
            { x: rect.x, y, w: traceWidth, h: pulseHeight },
            ctx.pulse,
            snap.cpu,
        );
        const label = rect.x + traceWidth + 3;
        canvas.put(label, y, `${percent(snap.cpu)} %`, {
            fg: loadColor(colors, snap.cpu),
            bold: true,
        });
        canvas.put(label, y + 1, msgs.labels.loadGlobal.slice(0, 16), { fg: colors.muted });
        canvas.put(
            label,
            y + 2,
            snap.load
                .map((v) => decimal(v, lang, 2))
                .join(" ")
                .slice(0, 18),
            { fg: colors.muted },
        );
        y += pulseHeight + 1;
        rows -= pulseHeight + 1;
    }

    const wanted = Math.min(8, snap.cores.length);
    const afterCores = rows - 1 - wanted;
    const summary = afterCores >= 3 ? Math.min(4, afterCores - 1) : 0;
    const coreRows = Math.max(0, Math.min(wanted, rows - 1 - (summary > 0 ? summary + 1 : 0)));
    if (coreRows >= 1) {
        rule(
            canvas,
            theme,
            colors,
            rect.x,
            y,
            leftWidth,
            `${msgs.labels.cores} · ${snap.cores.length}`,
        );
        drawCores(canvas, ctx, { x: rect.x, y: y + 1, w: leftWidth, h: coreRows });
    }
    if (summary > 0)
        drawSummary(canvas, ctx, { x: rect.x, y: y + 1 + coreRows, w: leftWidth, h: summary + 1 });

    const below = y + 1 + coreRows + (summary > 0 ? summary + 1 : 0);
    const spare = rect.y + rect.h - below - 1;
    if (spare >= BAND_MIN) {
        const height = Math.min(BAND_MAX, spare - 1);
        const half = Math.floor((leftWidth - 2) / 2);
        const top = below + 1;
        const second = rect.x + half + 2;
        rule(canvas, theme, colors, rect.x, top, half, "CPU");
        area(
            canvas,
            theme,
            { x: rect.x, y: top + 1, w: half, h: height },
            ctx.curves.cpu.tail(half),
            loadColor(colors, snap.cpu),
            "up",
        );
        if (snap.available.net) {
            // Same mirror as the network tab
            const up = Math.ceil(height / 2);
            const down = height - up;
            const peakDown = Math.max(ctx.curves.down.peak(), 100 * 1024);
            const peakUp = Math.max(ctx.curves.up.peak(), 20 * 1024);
            rule(canvas, theme, colors, second, top, half, msgs.tabs[4]);
            area(
                canvas,
                theme,
                { x: second, y: top + 1, w: half, h: up },
                ctx.curves.down.tail(half).map((v) => clamp(v / peakDown)),
                colors.info,
                "up",
            );
            area(
                canvas,
                theme,
                { x: second, y: top + 1 + up, w: half, h: down },
                ctx.curves.up.tail(half).map((v) => clamp(v / peakUp)),
                colors.pink,
                "down",
                false,
            );
        } else {
            rule(canvas, theme, colors, second, top, half, msgs.labels.ram);
            area(
                canvas,
                theme,
                { x: second, y: top + 1, w: half, h: height },
                ctx.curves.ram.tail(half),
                colors.info,
                "up",
            );
        }
    }

    if (!wide) return;

    const divider = rect.x + leftWidth + 1;
    for (let row = 0; row < rect.h; row++)
        canvas.put(divider, rect.y + row, theme.glyphs.v, { fg: colors.dim });
    const sx = divider + 2;

    // Drop order when the terminal is short: the last blocks asked are the first to go
    let free = rect.h;
    const consoleMin = 3;
    free -= consoleMin + 2;
    const network = free >= 3;
    if (network) free -= 3;
    const battery = snap.battery !== undefined && free >= 2;
    if (battery) free -= 2;
    const top = free >= 5;
    if (top) free -= 5;
    const consoleExtra = Math.min(free, 5);
    free -= consoleExtra;
    const consoleHeight = consoleMin + consoleExtra;
    const topCount = top ? 3 + Math.min(free, 5) : 0;

    let sy = rect.y;
    drawConsole(canvas, ctx, sx, sy, consoleHeight);
    sy += consoleHeight + 2;
    if (network) {
        sy += 1;
        drawNetwork(canvas, ctx, { x: sx, y: sy, w: SIDE_WIDTH - 1, h: 2 });
        sy += 2;
    }
    if (battery && snap.battery) {
        sy += 1;
        const info = snap.battery;
        const color = info.level < 0.2 && !info.charging ? colors.err : colors.ok;
        const at = gauge(canvas, theme, colors, sx, sy, 10, info.level, {
            segmented: true,
            color: () => color,
        });
        canvas.put(at + 1, sy, `${percent(info.level)}%`, { fg: color, bold: true });
        const extra = info.charging
            ? msgs.labels.charging
            : info.minutes
              ? msgs.labels.left(info.minutes)
              : "";
        canvas.put(at + 6, sy, extra.slice(0, SIDE_WIDTH - 18), { fg: colors.muted });
        sy += 1;
    }
    if (top) {
        sy += 1;
        canvas.put(
            sx,
            sy,
            `${msgs.labels.top} ${theme.glyphs.light.repeat(SIDE_WIDTH - msgs.labels.top.length - 1)}`,
            { fg: colors.dim },
        );
        ctx.procs.slice(0, topCount).forEach((proc, i) => {
            const row = sy + 1 + i;
            canvas.put(sx, row, left(plain(proc.name), 12), {});
            canvas.put(sx + 12, row, right(`${Math.round(proc.cpu * 100)}%`, 5), {
                fg: loadColor(colors, clamp(proc.cpu / 2)),
                bold: proc.cpu > 1,
            });
            canvas.put(sx + 18, row, right(formatSize(proc.mem, lang), 9), { fg: colors.muted });
        });
    }
}
