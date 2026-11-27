import { clamp, formatSize, percent } from "../../lib/format.ts";
import type { Canvas, Rect } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { area, gauge, left, loadColor, plain, right, rule, sparkline } from "../widgets.ts";

// Tallest history, most processes listed, and the longest bar of a process
const MAX_CHART = 12;
const MAX_LIST = 10;
const BAR_WIDTH = 50;

/**
 * Draws the memory tab: the stacked bar of used, cache and free memory, the swap, the
 * history, and the processes that hold the most.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen; the swap, history and process list are left out when short
 * @param ctx - Theme, colors, messages, curves, processes and the snapshot read for memory and swap
 */
export function drawMemory(canvas: Canvas, rect: Rect, ctx: Ctx): void {
    const { theme, colors, snap, msgs, lang } = ctx;
    const memory = snap.memory;
    const total = memory.total || 1;
    const used = memory.used / total;
    const cache = memory.cache / total;
    const label = msgs.labels;
    canvas.put(rect.x, rect.y, `${label.ram} `, { fg: colors.muted });
    canvas.put(
        rect.x + 4,
        rect.y,
        `${formatSize(memory.used, lang)} / ${formatSize(memory.total, lang)}`,
        { bold: true },
    );

    const width = Math.max(10, rect.w - 8);
    for (let i = 0; i < width; i++) {
        const t = i / width;
        if (t < used)
            canvas.put(rect.x + i, rect.y + 2, theme.glyphs.bar, { fg: loadColor(colors, t) });
        else if (t < used + cache)
            canvas.put(rect.x + i, rect.y + 2, theme.glyphs.bar, { fg: colors.cache });
        else canvas.put(rect.x + i, rect.y + 2, theme.glyphs.bar, { fg: colors.track });
    }
    canvas.put(rect.x + width + 2, rect.y + 2, `${percent(used)} %`, {
        fg: loadColor(colors, used),
        bold: true,
    });
    let at = rect.x;
    const legend: [string, string, string][] = [
        [label.used, formatSize(memory.used, lang), "text"],
        [label.cache, formatSize(memory.cache, lang), "cache"],
        [label.free, formatSize(memory.free, lang), "dim"],
    ];
    for (const [name, value, tone] of legend) {
        at = canvas.put(at, rect.y + 3, theme.glyphs.bar, {
            fg: tone === "text" ? loadColor(colors, used / 2) : colors[tone as "cache" | "dim"],
        });
        at = canvas.put(at, rect.y + 3, ` ${name} ${value}    `, { fg: colors.muted });
    }

    if (memory.swapTotal > 0 && rect.h >= 8) {
        canvas.put(rect.x, rect.y + 5, `${label.swap} `, { fg: colors.muted });
        const end = gauge(
            canvas,
            theme,
            colors,
            rect.x + 6,
            rect.y + 5,
            30,
            memory.swapUsed / memory.swapTotal,
        );
        canvas.put(
            end + 1,
            rect.y + 5,
            `${formatSize(memory.swapUsed, lang)} / ${formatSize(memory.swapTotal, lang)}`,
            {},
        );
    }

    const listRows = Math.min(MAX_LIST, Math.max(1, ctx.procs.length));
    const chart = Math.min(MAX_CHART, rect.h - 8 - (listRows + 3));
    const tall = chart >= 3;
    if (tall) {
        rule(canvas, theme, colors, rect.x, rect.y + 7, rect.w, label.historic);
        area(
            canvas,
            theme,
            { x: rect.x, y: rect.y + 8, w: rect.w, h: chart },
            ctx.curves.ram.tail(rect.w),
            loadColor(colors, used),
            "up",
        );
    } else if (rect.h >= 10) {
        canvas.put(rect.x, rect.y + 7, `${label.historic} `, { fg: colors.muted });
        sparkline(
            canvas,
            theme,
            colors,
            rect.x + 14,
            rect.y + 7,
            ctx.curves.ram.tail(Math.max(10, rect.w - 16)),
        );
    }

    const listTop = tall ? rect.y + 9 + chart : rect.y + 9;
    const rows = rect.y + rect.h - listTop - 1;
    if (rows >= 2) {
        rule(canvas, theme, colors, rect.x, listTop, rect.w, label.biggest);
        const biggest = [...ctx.procs]
            .sort((a, b) => b.mem - a.mem)
            .slice(0, Math.min(MAX_LIST, rows));
        const peak = biggest[0]?.mem || 1;
        biggest.forEach((proc, i) => {
            const y = listTop + 1 + i;
            canvas.put(rect.x, y, left(plain(proc.name), 14), {});
            gauge(
                canvas,
                theme,
                colors,
                rect.x + 15,
                y,
                Math.min(BAR_WIDTH, rect.w - 40),
                clamp(proc.mem / peak),
                { color: () => colors.info },
            );
            canvas.put(
                rect.x + 15 + Math.min(BAR_WIDTH, rect.w - 40) + 1,
                y,
                right(formatSize(proc.mem, lang), 9),
                { fg: colors.muted },
            );
        });
    }
}
