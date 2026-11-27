import type { Listener } from "../../core/sample.ts";
import { formatSize, type Lang } from "../../lib/format.ts";
import { cut, width } from "../../lib/text.ts";
import type { Canvas, Ink, Rect } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { plain } from "../widgets.ts";

import { type Column, placeColumns, putBar, putCell, putHeader, type Spec } from "./columns.ts";

/**
 * Which columns the section of listening ports keeps, as the room shrinks: STARTED BY goes
 * first, then PROJECT. Level 0 has both, level 1 has PROJECT, level 2 has neither.
 */
export const SECTION_LEVELS = 3;

// Narrowest and widest the columns of the section may be, in cells
const NAME = { min: 8, max: 17 };
const PROJECT = { min: 10, max: 24 };
const STARTED = { min: 12, max: 25 };
const BAR = { min: 3, max: 12 };
const MEM = 7;
const SINCE = 8;

/**
 * Formats the age of a process the way the `ports` script does, except that from ten days on
 * the hours go: the age then stays within the 8 cells of the column ("150 d" rather than
 * "150 d 0 h").
 *
 * @param seconds - Seconds since it started
 * @param lang - Language of the day unit
 * @returns "42 s", "12 min", "5 h 03", "2 d 4 h" or "12 d" ("2 j 4 h" and "12 j" in French)
 */
export function formatSince(seconds: number, lang: Lang): string {
    const s = Math.max(0, Math.floor(seconds));
    if (s < 60) return `${s} s`;
    if (s < 3600) return `${Math.floor(s / 60)} min`;
    if (s < 86_400) {
        return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
    }
    const days = Math.floor(s / 86_400);
    const unit = lang === "fr" ? "j" : "d";
    return days >= 10 ? `${days} ${unit}` : `${days} ${unit} ${Math.floor((s % 86_400) / 3600)} h`;
}

/**
 * Writes the lowest port of a process, and how many more it listens on.
 *
 * @param ports - Ports, ascending
 * @param colon - Whether a colon goes before the port, as in the process table
 * @returns ":3000", or ":3000 +2" when there are more ("3000 +2" without the colon)
 */
export function portTag(ports: number[], colon = true): string {
    return `${colon ? ":" : ""}${ports[0]}${ports.length > 1 ? ` +${ports.length - 1}` : ""}`;
}

/**
 * Places the columns of the section of listening ports.
 *
 * @param ctx - Frame context, read for the column labels of its messages
 * @param total - Width of the table
 * @param level - How much is kept, from 0 (everything) to 2 (the least)
 * @param idWidth - Width of the first column, shared with the table of processes
 * @returns The columns, or undefined when this level does not fit the width
 */
export function sectionColumns(
    ctx: Ctx,
    total: number,
    level: number,
    idWidth: number,
): Column[] | undefined {
    const label = ctx.msgs.labels;
    const build = (withBar: boolean): Spec[] => {
        const specs: Spec[] = [
            { key: "port", label: label.port, align: "left", min: idWidth, max: idWidth },
            { key: "name", label: label.name, align: "left", ...NAME, rank: 0 },
        ];
        if (withBar) specs.push({ key: "bar", label: "", align: "left", ...BAR, rank: 9 });
        specs.push(
            { key: "mem", label: label.mem, align: "right", min: MEM, max: MEM },
            { key: "since", label: label.since, align: "right", min: SINCE, max: SINCE },
        );
        if (level <= 1)
            specs.push({
                key: "project",
                label: label.project,
                align: "left",
                ...PROJECT,
                rank: 2,
            });
        if (level === 0)
            specs.push({
                key: "started",
                label: label.startedBy,
                align: "left",
                ...STARTED,
                rank: 1,
            });
        return specs;
    };
    return placeColumns(build(true), total) ?? placeColumns(build(false), total);
}

/**
 * Shortens a folder from the left, so the part that tells projects apart stays: its tail.
 *
 * @param text - Plain ASCII text, one cell per character
 * @param cells - Cells available
 * @param ellipsis - Mark put where the beginning was cut
 * @returns The text itself when it fits, else the ellipsis and the end of the text
 */
export function tail(text: string, cells: number, ellipsis: string): string {
    if (text.length <= cells) return text;
    const room = Math.max(0, cells - width(ellipsis));
    return ellipsis + (room > 0 ? text.slice(-room) : "");
}

/**
 * Counts what the summary line tells about.
 *
 * @param listeners - Listening processes
 * @returns Distinct ports, listeners left alone, and the memory they hold in bytes, each process counted once
 */
export function tally(listeners: Listener[]): { ports: number; alone: number; held: number } {
    return {
        ports: new Set(listeners.flatMap((listener) => listener.ports)).size,
        alone: listeners.filter((listener) => listener.alone).length,

        // A child that listens too is in the memory of its parent's row as well: count it once
        held: listeners.reduce((sum, listener) => sum + listener.mem - (listener.shared ?? 0), 0),
    };
}

/**
 * Draws the section of listening ports: a titled rule, the header and the visible rows.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen
 * @param y - Row of the rule
 * @param ctx - Frame context, read for the theme, colors, messages and language
 * @param columns - Columns from `sectionColumns`
 * @param rows - The listeners to draw, already windowed
 * @param focus - Whether the keys act on this list, and which row is selected in `rows`
 */
export function drawSection(
    canvas: Canvas,
    rect: Rect,
    y: number,
    ctx: Ctx,
    columns: Column[],
    rows: Listener[],
    focus: { active: boolean; selected: number },
): void {
    const { theme, colors, msgs, lang } = ctx;
    const g = theme.glyphs;
    const ellipsis = g.ellipsis;
    canvas.put(rect.x, y, g.light.repeat(rect.w), { fg: colors.dim });
    const title = ` ${cut(msgs.labels.listening, Math.max(0, rect.w - 6), ellipsis)} `;
    canvas.put(rect.x + 2, y, title, {
        fg: focus.active ? colors.accent : colors.text,
        bold: true,
    });
    putHeader(
        canvas,
        rect,
        y + 1,
        columns,
        { base: { fg: colors.muted }, mark: { fg: colors.muted } },
        ellipsis,
    );

    const by = (key: string) => columns.find((column) => column.key === key);
    const peak = Math.max(1, ...rows.map((listener) => listener.mem));
    rows.forEach((listener, i) => {
        const row = y + 2 + i;
        const selected = focus.active && i === focus.selected;
        const bg = selected ? colors.selBg : undefined;
        if (selected) canvas.shade(rect.x, row, rect.w, colors.selBg);
        canvas.put(rect.x, row, selected ? (theme.unicode ? "▌" : ">") : " ", {
            fg: colors.accent,
            bg,
        });
        const text = (key: string, value: string, ink: Ink) => {
            const column = by(key);
            if (column) putCell(canvas, rect, row, column, value, { ...ink, bg }, ellipsis);
        };
        text("port", portTag(listener.ports, false), { fg: colors.accent, bold: true });
        text("name", plain(listener.name), { fg: colors.text, bold: selected });
        const bar = by("bar");
        if (bar) putBar(canvas, rect, row, bar, listener.mem / peak, { theme, colors, bg }, true);
        text("mem", formatSize(listener.mem, lang), { fg: colors.muted });
        text("since", formatSince(listener.since, lang), { fg: colors.muted });
        const folder = by("project");
        if (folder)
            text("project", tail(plain(listener.project), folder.w, ellipsis), {
                fg: colors.muted,
            });
        if (listener.alone) {
            const who = listener.tool ? `${plain(listener.tool)}, ` : "";
            text("started", `${g.dot} ${who}${msgs.labels.alone}`, { fg: colors.warn });
        } else {
            text("started", listener.tool ? plain(listener.tool) : "-", { fg: colors.dim });
        }
    });
}

/**
 * Draws the summary line: how many ports, how many left alone, how much memory they hold, and
 * how much memory is free when there is room. What does not fit is left out, last parts first.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen
 * @param y - Row of the canvas, counted from its top
 * @param ctx - Frame context, read for messages, ports read state and snap.memory
 * @param listeners - Listening processes
 */
export function drawSummary(
    canvas: Canvas,
    rect: Rect,
    y: number,
    ctx: Ctx,
    listeners: Listener[],
): void {
    const { theme, colors, msgs, lang, snap } = ctx;
    const label = msgs.labels;
    const sep = " · ";
    if (listeners.length === 0) {
        // Not reading is not the same as nothing listening
        const text = ctx.portsRead === false ? label.portsPending : label.noPorts;
        canvas.put(rect.x + 2, y, cut(text, rect.w - 2, theme.glyphs.ellipsis), {
            fg: colors.muted,
        });
        return;
    }
    const count = tally(listeners);
    const free = Math.max(0, snap.memory.total - snap.memory.used);
    const parts: [string, Ink][] = [
        [label.ports_n(count.ports), { fg: colors.text, bold: true }],
        [label.alone_n(count.alone), { fg: count.alone > 0 ? colors.warn : colors.muted }],
        [label.held(formatSize(count.held, lang)), { fg: colors.muted }],
    ];
    if (snap.memory.total > 0)
        parts.push([
            label.freeOf(formatSize(free, lang), formatSize(snap.memory.total, lang)),
            { fg: colors.muted },
        ]);

    let used = 2;
    let kept = 0;
    for (const [text] of parts) {
        const next = used + (kept > 0 ? sep.length : 0) + width(text);
        if (kept > 0 && next > rect.w) break;
        used = next;
        kept++;
    }
    canvas.put(rect.x, y, theme.glyphs.dot, {
        fg: count.alone > 0 ? colors.warn : colors.ok,
    });
    let x = rect.x + 2;
    parts.slice(0, kept).forEach(([text, ink], i) => {
        if (i > 0) x = canvas.put(x, y, sep, { fg: colors.dim });
        x = canvas.put(x, y, i === 0 ? cut(text, rect.w - 2, theme.glyphs.ellipsis) : text, ink);
    });
}
