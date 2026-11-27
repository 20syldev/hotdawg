import { percent } from "../../lib/format.ts";
import type { Canvas, Rect } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { gauge, loadColor, right } from "../widgets.ts";

// Most rows one column of cores takes before a second column starts
const MAX_ROWS = 8;

/**
 * Draws one row per core, in as many columns as the height asks for: id, gauge, percentage.
 * When the width is too short for gauges, only the id and the percentage are drawn.
 *
 * @param canvas - Canvas to draw on
 * @param ctx - Frame context, read for snap.cores, the load of each core from 0 to 1
 * @param rect - Where the cores go
 */
export function drawCores(canvas: Canvas, ctx: Ctx, rect: Rect): void {
    const { theme, colors, snap } = ctx;
    const count = snap.cores.length;
    if (count === 0 || rect.h < 1) return;
    const perColumn = Math.min(rect.h, MAX_ROWS, count);
    const columns = Math.ceil(count / perColumn);
    const columnWidth = Math.floor(rect.w / columns);

    // Id (2) and a gap, the gauge, a gap and the percentage (4), then a gap before the next column
    const barWidth = columnWidth - 3 - 1 - 4 - 2;
    snap.cores.forEach((load, i) => {
        const column = Math.floor(i / perColumn);
        const x = rect.x + column * columnWidth;
        const y = rect.y + (i % perColumn);
        canvas.put(x, y, String(i).padStart(2), { fg: colors.dim });
        let at = x + 3;
        if (barWidth >= 3) at = gauge(canvas, theme, colors, at, y, barWidth, load) + 1;
        const hot = load > 0.6;
        canvas.put(at, y, right(`${percent(load)}%`, 4), {
            fg: hot ? loadColor(colors, load) : colors.muted,
            bold: hot,
        });
    });
}
