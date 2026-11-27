import { clamp, formatRate, formatSize } from "../../lib/format.ts";
import type { Canvas, Rect } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { area, left, plain, rule } from "../widgets.ts";

// Heights of the two curves in the network tab
const MAX_HALF = 14;

/**
 * Draws the network tab: the receive curve growing up and the send curve hanging down from
 * the same line, the rates and peaks on the right, then the interfaces and their totals.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen
 * @param ctx - Frame context, read for snap (net availability, rates, interfaces) and curves
 */
export function drawNetwork(canvas: Canvas, rect: Rect, ctx: Ctx): void {
    const { theme, colors, snap, msgs, lang, curves } = ctx;
    const label = msgs.labels;
    if (!snap.available.net) {
        canvas.put(rect.x, rect.y, label.unavailable, { fg: colors.muted });
        return;
    }

    // Interfaces keep a rule, a blank row and a line each; the curves take the rest
    const lines = Math.min(snap.ifaces.length, 8);
    const reserved = lines > 0 ? lines + 3 : 0;
    const half = Math.max(1, Math.min(MAX_HALF, Math.floor((rect.h - 2 - reserved) / 2)));
    const chart = Math.max(10, rect.w - 22);
    const peakDown = Math.max(curves.down.peak(), 100 * 1024);
    const peakUp = Math.max(curves.up.peak(), 20 * 1024);
    area(
        canvas,
        theme,
        { x: rect.x, y: rect.y, w: chart, h: half },
        curves.down.tail(chart).map((v) => clamp(v / peakDown)),
        colors.info,
        "up",
        false,
    );

    const missing = chart - curves.down.tail(chart).length;
    canvas.put(rect.x, rect.y + half, theme.glyphs.track.repeat(missing), { fg: colors.dim });
    canvas.put(rect.x + missing, rect.y + half, theme.glyphs.light.repeat(chart - missing), {
        fg: colors.dim,
    });
    area(
        canvas,
        theme,
        { x: rect.x, y: rect.y + half + 1, w: chart, h: half },
        curves.up.tail(chart).map((v) => clamp(v / peakUp)),
        colors.pink,
        "down",
        false,
    );

    const side = rect.x + chart + 3;
    canvas.put(side, rect.y, `${theme.glyphs.down} ${label.receive}`, { fg: colors.muted });
    canvas.put(side, rect.y + 1, formatRate(snap.down, lang), { fg: colors.info, bold: true });
    canvas.put(side, rect.y + 2, `${label.peak} ${formatRate(curves.down.peak(), lang)}`, {
        fg: colors.dim,
    });
    canvas.put(side, rect.y + half + 1, `${theme.glyphs.up} ${label.send}`, { fg: colors.muted });
    canvas.put(side, rect.y + half + 2, formatRate(snap.up, lang), { fg: colors.pink, bold: true });
    canvas.put(side, rect.y + half + 3, `${label.peak} ${formatRate(curves.up.peak(), lang)}`, {
        fg: colors.dim,
    });

    const top = rect.y + half * 2 + 2;
    if (rect.y + rect.h - top < 3) return;
    rule(canvas, theme, colors, rect.x, top, rect.w, label.interfaces);
    snap.ifaces.slice(0, rect.y + rect.h - top - 1).forEach((iface, i) => {
        const y = top + 1 + i;
        const online = Boolean(iface.address);
        canvas.put(rect.x, y, theme.glyphs.dot, { fg: online ? colors.ok : colors.dim });
        canvas.put(rect.x + 2, y, left(plain(iface.name), 9), {
            bold: online,
            fg: online ? colors.text : colors.muted,
        });
        canvas.put(rect.x + 12, y, online ? left(iface.address ?? "", 16) : label.down, {
            fg: online ? colors.muted : colors.dim,
        });
        if (online) {
            canvas.put(
                rect.x + 30,
                y,
                `${label.total} ${theme.glyphs.down} ${formatSize(iface.rx, lang)}  ${theme.glyphs.up} ${formatSize(iface.tx, lang)}`,
                { fg: colors.dim },
            );
        }
    });
}
