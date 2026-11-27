import type { Listener } from "../../core/sample.ts";
import { clamp, formatSize } from "../../lib/format.ts";
import { cut, width } from "../../lib/text.ts";
import type { Canvas, Rect } from "../canvas.ts";
import type { Ctx, Target } from "../context.ts";
import { loadColor, plain } from "../widgets.ts";

import { type Column, placeColumns, putBar, putCell, putHeader, type Spec } from "./columns.ts";
import { drawSection, drawSummary, portTag, SECTION_LEVELS, sectionColumns } from "./ports.ts";

/**
 * Finds the first process shown so that the selected one stays in view.
 *
 * @param selected - Index of the selected process
 * @param shown - Rows of the list
 * @param count - Number of items in the list, listening ports included
 * @returns Index of the first process drawn
 */
export function windowStart(selected: number, shown: number, count: number): number {
    if (count <= shown) return 0;
    return clamp(selected - Math.floor(shown / 2), 0, count - shown);
}

/**
 * How much of the listening ports the tab shows. When room runs out, the least interesting
 * parts go first: extra rows of both lists, then the STARTED BY column, then PROJECT, then the
 * whole section (only the summary line stays), then the summary and the PORT column too.
 *
 * The "list" mode shows the table, the section of listening ports and the summary line. The
 * "summary" mode shows the table with a :PORT column and the summary line. The "table" mode
 * shows the plain table of processes.
 */
export type Mode = "list" | "summary" | "table";

/**
 * Where everything goes in the Processes tab, from the room it is given.
 *
 * The table holds the columns of the process table, with a :PORT column when ports are shown.
 * The section holds the columns of the section of listening ports and is empty unless the mode
 * is "list". The tableRows and listRows fields count the rows of the process table and of the
 * section.
 */
export interface Plan {
    mode: Mode;
    table: Column[];
    section: Column[];
    tableRows: number;
    listRows: number;
}

// Rows the full layout needs besides both lists: headers, blank rows, the rule and the summary
const LIST_OVERHEAD = 6;

// Rows of the summary layout besides the table rows: its header, a blank row and the summary line
const SUMMARY_OVERHEAD = 3;

// Least rows of the table, in the summary layout
const SUMMARY_TABLE = 4;

/**
 * What each level of the section asks for in rows. A level is taken when the body has room for
 * its table rows and its list rows together (counts capped by what exists), and the width fits
 * its columns; the first level that does wins, so the terminal loses STARTED BY, then PROJECT,
 * before the section collapses.
 */
const LEVELS = [
    { table: 6, list: 6 },
    { table: 5, list: 4 },
    { table: 4, list: 3 },
];

// Key of the process id column, shared by the columns and the cells
const PID = "pid";

// Cells of the name of a process a confirmation keeps before it shortens the list of ports
const CONFIRM_NAME = 12;

// Width of the first column of both lists at every size, so the layout does not jump
const ID_WIDTH = 8;

/**
 * Lists the listening processes of a frame.
 *
 * @param ctx - Frame context, read for its listeners and the listeners of its snapshot
 * @returns The listeners of the context, else those of the snapshot
 */
export function listenersOf(ctx: Ctx): Listener[] {
    return ctx.listeners ?? ctx.snap.listeners ?? [];
}

/**
 * Places the columns of the process table.
 *
 * The bar goes first when the width is short, then the :PORT column.
 *
 * @param ctx - Frame context, read for the column labels of its messages
 * @param total - Width of the table
 * @param idWidth - Width of the first column
 * @param withPort - Whether a :PORT column is wanted
 * @returns The columns; empty when the width is too small for any
 */
export function tableColumns(
    ctx: Ctx,
    total: number,
    idWidth: number,
    withPort: boolean,
): Column[] {
    const label = ctx.msgs.labels;
    const build = (bar: boolean, port: boolean, name: number): Spec[] => {
        const specs: Spec[] = [
            { key: PID, label: label.pid, align: "left", min: idWidth, max: idWidth },
            { key: "name", label: label.name, align: "left", min: name, max: 16, rank: 0 },
        ];
        if (bar) specs.push({ key: "bar", label: "", align: "left", min: 4, max: 20, rank: 9 });
        specs.push(
            { key: "cpu", label: label.cpu, align: "right", min: 6, max: 6 },
            { key: "mem", label: label.mem, align: "right", min: 8, max: 8 },
        );
        if (port) specs.push({ key: "port", label: label.port, align: "left", min: 9, max: 9 });
        return specs;
    };
    const tries: [boolean, boolean, number][] = [
        [true, withPort, 8],
        [false, withPort, 8],
        [false, false, 8],
        [false, false, 3],
    ];
    for (const [bar, port, name] of tries) {
        const columns = placeColumns(build(bar, port, name), total);
        if (columns) return columns;
    }
    return [];
}

/**
 * Decides what the Processes tab shows in a body of this size.
 *
 * The same plan is used to draw and to tell the interface whether the list of ports is on
 * screen, so a key never acts on a list nobody sees.
 *
 * @param rect - Body of the screen
 * @param ctx - Frame context, read for procs, listeners and snap.available.ports
 * @returns The mode, the columns and the rows of both lists
 */
export function planProcs(rect: Rect, ctx: Ctx): Plan {
    const count = ctx.procs.length;
    const ports = listenersOf(ctx).length;

    // The last two rows of the body are kept: a blank row, then the confirmation or notice
    const usable = Math.max(0, rect.h - 2);
    const idWidth = ID_WIDTH;
    const flat: Plan = {
        mode: "table",
        table: tableColumns(ctx, rect.w, idWidth, false),
        section: [],
        tableRows: Math.max(0, usable - 1),
        listRows: 0,
    };
    if (!ctx.snap.available.ports) return flat;

    if (ports > 0) {
        const room = usable - LIST_OVERHEAD;
        for (let level = 0; level < SECTION_LEVELS; level++) {
            const need = LEVELS[level]!;
            const tableMin = Math.min(count, need.table);
            const listMin = Math.min(ports, need.list);
            if (room < tableMin + listMin) continue;
            const section = sectionColumns(ctx, rect.w, level, idWidth);
            if (!section) continue;

            // The list gets up to half the room, the table the rest; unused room goes to the other
            const want = Math.min(ports, Math.max(listMin, Math.floor(room / 2)), room - tableMin);
            const tableRows = Math.min(count, room - want);
            return {
                mode: "list",
                table: tableColumns(ctx, rect.w, idWidth, true),
                section,
                tableRows,
                listRows: Math.min(ports, room - tableRows),
            };
        }
    }
    const tableMin = Math.min(count, SUMMARY_TABLE);
    if (usable >= tableMin + SUMMARY_OVERHEAD) {
        return {
            mode: "summary",
            table: tableColumns(ctx, rect.w, idWidth, ports > 0),
            section: [],
            tableRows: Math.min(count, usable - SUMMARY_OVERHEAD),
            listRows: 0,
        };
    }
    return flat;
}

/**
 * Where the rows of a list are on screen.
 *
 * The y field is the row of the canvas that holds the first visible item, first is the index of
 * that item in the list, and rows is the number of items visible.
 */
export interface Area {
    y: number;
    first: number;
    rows: number;
}

/**
 * Tells which rows of the screen hold which items of each list, for the mouse.
 *
 * @param rect - Body of the screen
 * @param ctx - Frame context, read for procs, selected, listeners and listSelected
 * @param plan - What the tab shows, from `planProcs`
 * @returns The rows of the table of processes, and those of the listening ports when shown
 */
export function procsAreas(
    rect: Rect,
    ctx: Ctx,
    plan: Plan = planProcs(rect, ctx),
): { procs: Area; ports?: Area } {
    const count = ctx.procs.length;
    const first = windowStart(ctx.selected, plan.tableRows, count);
    const procs = {
        y: rect.y + 1,
        first,
        rows: Math.max(0, Math.min(plan.tableRows, count - first)),
    };
    if (plan.mode !== "list") return { procs };

    const total = listenersOf(ctx).length;
    const selected = clamp(ctx.listSelected ?? 0, 0, Math.max(0, total - 1));
    const start = windowStart(selected, plan.listRows, total);

    // The rule of the section sits one blank row under the table, its header under the rule
    const y = procs.y + procs.rows + 1 + 2;
    return {
        procs,
        ports: { y, first: start, rows: Math.max(0, Math.min(plan.listRows, total - start)) },
    };
}

/**
 * Writes the question that asks to terminate a process, so that the choice at its end is always
 * there: the name of the process is cut first, then the whole question if that is not enough.
 *
 * @param ctx - Frame context, read for the question texts, the key names and the ellipsis glyph
 * @param target - What would be terminated
 * @param cells - Cells the line may take
 * @returns The line, at most `cells` wide, ending with the `[y/n]` choice
 */
export function confirmLine(ctx: Ctx, target: Target, cells: number): string {
    const { msgs, theme } = ctx;
    const ellipsis = theme.glyphs.ellipsis;
    const name = plain(target.name);
    const all = target.ports ?? [];
    const ask = (shown: string, ports: string | undefined) =>
        ports
            ? msgs.labels.confirmKillPorts(shown, target.pid, ports, all.length)
            : msgs.labels.confirmKill(shown, target.pid);
    const choice = `  [${msgs.keys.yes[0]}/${msgs.keys.no[0]}] `;
    const room = cells - 1 - width(choice);
    if (room <= 0) return cut(` ${ask(name, all.join(", "))}${choice}`, cells, ellipsis);

    const tries: [string | undefined, number][] = all.length
        ? [
              [all.join(", "), Math.min(width(name), CONFIRM_NAME)],
              [portTag(all, false), 1],
          ]
        : [[undefined, 1]];
    for (const [ports, least] of tries) {
        for (let n = width(name); n >= least; n--) {
            const text = ask(cut(name, n, ellipsis), ports);
            if (width(text) <= room) return ` ${text}${choice}`;
        }
    }
    return ` ${cut(ask(name, portTag(all, false)), room, ellipsis)}${choice}`;
}

/**
 * Draws the processes tab: a table with a bar for the cpu and the listening port of the
 * processes that have one, and, when there is room, the section of listening ports and a summary
 * line. A line at the bottom asks for a confirmation or tells what happened.
 *
 * @param canvas - Canvas to draw on
 * @param rect - Body of the screen
 * @param ctx - Frame context, read for procs, listeners, selection, focus, sort, confirm and notice
 */
export function drawProcs(canvas: Canvas, rect: Rect, ctx: Ctx): void {
    const { theme, colors, msgs, lang } = ctx;
    const label = msgs.labels;
    if (!ctx.snap.available.procs) {
        canvas.put(rect.x, rect.y, label.unavailable, { fg: colors.muted });
        return;
    }
    const plan = planProcs(rect, ctx);
    const listeners = listenersOf(ctx);
    const onPorts = plan.mode === "list" && ctx.focus === "ports";
    const ellipsis = theme.glyphs.ellipsis;
    const by = (key: string) => plan.table.find((column) => column.key === key);

    putHeader(
        canvas,
        rect,
        rect.y,
        plan.table,
        { base: { fg: colors.muted }, mark: { fg: colors.accent, bold: true } },
        ellipsis,
        ctx.sort,
    );

    const portOf = new Map(listeners.map((listener) => [listener.pid, listener.ports]));
    const areas = procsAreas(rect, ctx, plan);
    const first = areas.procs.first;
    const rows = ctx.procs.slice(first, first + areas.procs.rows);
    rows.forEach((proc, i) => {
        const y = areas.procs.y + i;
        const selected = !onPorts && first + i === ctx.selected;
        const bg = selected ? colors.selBg : undefined;
        if (selected) canvas.shade(rect.x, y, rect.w, colors.selBg);
        canvas.put(rect.x, y, selected ? (theme.unicode ? "▌" : ">") : " ", {
            fg: colors.accent,
            bg,
        });
        const text = (key: string, value: string, ink: Parameters<typeof canvas.put>[3]) => {
            const column = by(key);
            if (column) putCell(canvas, rect, y, column, value, { ...ink, bg }, ellipsis);
        };
        text(PID, String(proc.pid), { fg: colors.dim });
        text("name", plain(proc.name), { bold: selected });
        const bar = by("bar");
        if (bar) putBar(canvas, rect, y, bar, proc.cpu / 2.6, { theme, colors, bg });
        text("cpu", `${Math.round(proc.cpu * 100)} %`, {
            fg: loadColor(colors, clamp(proc.cpu / 2)),
            bold: proc.cpu > 1,
        });
        text("mem", formatSize(proc.mem, lang), { fg: colors.muted });
        const ports = portOf.get(proc.pid);
        if (ports?.length) text("port", portTag(ports), { fg: colors.accent, bold: true });
    });

    let y = rect.y + 1 + rows.length + 1;
    if (plan.mode === "list" && areas.ports) {
        const selected = clamp(ctx.listSelected ?? 0, 0, Math.max(0, listeners.length - 1));
        const start = areas.ports.first;
        drawSection(
            canvas,
            rect,
            y,
            ctx,
            plan.section,
            listeners.slice(start, start + areas.ports.rows),
            { active: onPorts, selected: selected - start },
        );
        y += 2 + plan.listRows + 1;
    }
    if (plan.mode !== "table") drawSummary(canvas, rect, y, ctx, listeners);

    const bottom = rect.y + rect.h - 1;
    if (ctx.confirm) {
        canvas.put(rect.x, bottom, confirmLine(ctx, ctx.confirm, rect.w), {
            fg: colors.paper,
            bg: colors.warn,
            bold: true,
        });
    } else if (ctx.notice) {
        canvas.put(rect.x, bottom, ctx.notice, { fg: colors.accent });
    }
}
