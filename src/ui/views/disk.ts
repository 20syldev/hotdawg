import { clamp, formatRate, formatSize, percent } from "../../lib/format.ts";
import type { Canvas, Rect } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { area, gauge, left, loadColor, plain, right, rule } from "../widgets.ts";

// Height of each of the two curves, at most
const MAX_HALF = 14;

/**
 * Draws the disk tab: one gauge per mounted disk, then the read and write rates as two
 * curves, reads growing up and writes hanging down from the same line.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen
 * @param ctx - Frame context, read for snap (disk availability, mounts, rates) and curves
 */
export function drawDisk(canvas: Canvas, rect: Rect, ctx: Ctx): void {
    const { theme, colors, snap, msgs, lang, curves } = ctx;
    const label = msgs.labels;
    if (!snap.available.disk) {
        canvas.put(rect.x, rect.y, label.unavailable, { fg: colors.muted });
        return;
    }
    const shown = Math.min(snap.mounts.length, Math.max(1, Math.floor((rect.h - 9) / 2)));
    const barWidth = Math.max(10, Math.min(36, rect.w - 54));
    snap.mounts.slice(0, shown).forEach((mount, i) => {
        const y = rect.y + i * 2;
        const ratio = mount.total ? mount.used / mount.total : 0;
        canvas.put(rect.x, y, left(plain(mount.path), 11), { bold: true });
        const at = gauge(canvas, theme, colors, rect.x + 12, y, barWidth, ratio);
        canvas.put(at + 1, y, right(`${percent(ratio)} %`, 5), {
            fg: loadColor(colors, ratio),
            bold: true,
        });
        canvas.put(
            at + 8,
            y,
            `${formatSize(mount.used, lang)} / ${formatSize(mount.total, lang)}`,
            { fg: colors.muted },
        );
        canvas.put(at + 8 + 22, y, plain(mount.device), { fg: colors.dim });
    });

    const top = rect.y + shown * 2 + 1;
    const space = rect.y + rect.h - top;
    if (space < 5) return;
    rule(canvas, theme, colors, rect.x, top, rect.w, label.io);
    const half = Math.min(MAX_HALF, Math.floor((space - 2) / 2));
    const chart = Math.max(10, rect.w - 20);
    const peakRead = Math.max(curves.read.peak(), 5 * 1024 * 1024);
    const peakWrite = Math.max(curves.write.peak(), 5 * 1024 * 1024);
    area(
        canvas,
        theme,
        { x: rect.x, y: top + 1, w: chart, h: half },
        curves.read.tail(chart).map((v) => clamp(v / peakRead)),
        colors.info,
        "up",
        false,
    );

    const missing = chart - curves.read.tail(chart).length;
    canvas.put(rect.x, top + 1 + half, theme.glyphs.track.repeat(missing), { fg: colors.dim });
    canvas.put(rect.x + missing, top + 1 + half, theme.glyphs.light.repeat(chart - missing), {
        fg: colors.dim,
    });
    area(
        canvas,
        theme,
        { x: rect.x, y: top + 2 + half, w: chart, h: half },
        curves.write.tail(chart).map((v) => clamp(v / peakWrite)),
        colors.pink,
        "down",
        false,
    );
    canvas.put(rect.x + chart + 2, top + 1, `${theme.glyphs.up} ${label.read}`, {
        fg: colors.muted,
    });
    canvas.put(rect.x + chart + 2, top + 2, formatRate(snap.read, lang), {
        fg: colors.info,
        bold: true,
    });
    canvas.put(rect.x + chart + 2, top + 2 + half, `${theme.glyphs.down} ${label.write}`, {
        fg: colors.muted,
    });
    canvas.put(rect.x + chart + 2, top + 3 + half, formatRate(snap.write, lang), {
        fg: colors.pink,
        bold: true,
    });
}
