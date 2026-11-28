import type { Mood } from "../core/state.ts";
import { formatUptime } from "../lib/format.ts";
import { cut, width } from "../lib/text.ts";

import { Canvas, type Colors, type Rect } from "./canvas.ts";
import type { Ctx } from "./context.ts";
import { drawLogo, LOGO_WIDTH } from "./logo.ts";
import { drawMascot, MASCOT_WIDTH } from "./mascot.ts";
import { mix, type Rgb } from "./theme.ts";
import { drawCpu } from "./views/cpu.ts";
import { drawDisk } from "./views/disk.ts";
import { drawMemory } from "./views/memory.ts";
import { drawNetwork } from "./views/network.ts";
import { drawOverview } from "./views/overview.ts";
import { type Area, drawProcs, planProcs, procsAreas } from "./views/procs.ts";
import { plain } from "./widgets.ts";

// Terminals under this size get a message instead of a broken layout
export const MIN_COLS = 40;
export const MIN_ROWS = 8;

// The mascot, the full header and the banner need this much room
const FULL_ROWS = 28;
const FULL_COLS = 70;

// The stats of the header are drawn down to this width, in cells
const MIN_STATS = 24;

const FULL_HEADER = 7;
const COMPACT_HEADER = 3;

/**
 * A drawn frame and where the tabs sit, so a click can find the tab under it.
 *
 * The tabs field holds the first and last column of each tab on the row tabRow, which is -1 when
 * the terminal is too small to draw any. The mascot flag tells whether the header shows the
 * mascot, the only thing that moves on most tabs. The list flag tells whether the list of
 * listening ports is on screen, so the keys can move between lists. The areas field gives the
 * rows of the two lists of the Processes tab so the mouse can pick one, and is absent elsewhere.
 */
export interface Frame {
    canvas: Canvas;
    tabRow: number;
    tabs: [number, number][];
    mascot: boolean;
    list: boolean;
    areas?: { procs: Area; ports?: Area };
}

/**
 * Picks the color of a mood.
 *
 * @param colors - Colors of the theme, read for ok, warn and err
 * @param mood - Mood of the verdict: calm, hot or crit
 * @returns Green for calm, amber for hot, red for critical
 */
export function moodColor(colors: Colors, mood: Mood): Rgb {
    return mood === "calm" ? colors.ok : mood === "hot" ? colors.warn : colors.err;
}

/**
 * Picks one of the phrases of a mood, the same one for a whole minute.
 *
 * @param phrases - Phrases of the mood, at least one
 * @param at - Time in milliseconds since the epoch, as in a snapshot
 * @returns The phrase of the current minute, cycling through the list
 */
export function phraseAt(phrases: string[], at: number): string {
    return phrases[Math.floor(at / 60_000) % phrases.length]!;
}

/**
 * Draws the line of keys at the bottom of the screen.
 *
 * @param canvas - Canvas to draw on; keys that do not fit its width are dropped
 * @param ctx - Context read for the colors, the key labels and which list has the focus
 * @param tab - Index of the current tab; the Processes tab (5) has its own set of keys
 * @param y - Row index of the keys, counted from the top of the canvas
 * @param list - Whether the ports list is on screen, which is also what shows the key l
 */
function drawKeys(canvas: Canvas, ctx: Ctx, tab: number, y: number, list: boolean): void {
    const { colors, msgs } = ctx;
    const keys: [string, string][] =
        tab === 5
            ? [
                  ["↑ ↓", msgs.keys.pick],
                  ...(list
                      ? [
                            ["l", ctx.focus === "ports" ? msgs.keys.procs : msgs.keys.ports] as [
                                string,
                                string,
                            ],
                        ]
                      : []),
                  ["s", msgs.keys.sort],
                  ["k", msgs.keys.kill],
                  ["← →", msgs.keys.tabs],
                  ["?", msgs.keys.help],
                  ["q", msgs.keys.quit],
              ]
            : [
                  ["← →", msgs.keys.tabs],
                  ["1-6", msgs.keys.goto],
                  ["p", msgs.keys.pause],
                  ["?", msgs.keys.help],
                  ["q", msgs.keys.quit],
              ];

    // Too narrow for every key: drop the least useful, the key to switch lists last on Processes
    const dropOrder = tab === 5 ? ["s", "k", "← →", "?", "l"] : [];
    const size = (list: [string, string][]) =>
        list.reduce((sum, [key, label]) => sum + key.length + label.length + 6, 0);
    while (keys.length > 2 && size(keys) > canvas.cols - 2) {
        const next = dropOrder
            .map((key) => keys.findIndex(([name]) => name === key))
            .find((i) => i > 0 && i < keys.length - 1);
        keys.splice(next ?? 1, 1);
    }
    let x = 2;
    keys.forEach(([key, label], i) => {
        if (i > 0) x = canvas.put(x, y, "  ·  ", { fg: colors.dim });
        x = canvas.put(x, y, key, { fg: colors.accent, bold: true });
        x = canvas.put(x, y, ` ${label}`, { fg: colors.muted });
    });
}

/**
 * Draws the help box over the middle of the screen.
 *
 * @param canvas - Canvas to draw on; the box is clamped to its width and its text is cut to fit
 * @param ctx - Context read for the help texts (msgs.help), the colors and the theme glyphs
 */
function drawHelp(canvas: Canvas, ctx: Ctx): void {
    const { colors, msgs, theme } = ctx;
    const lines = msgs.help.lines;
    const keyWidth = Math.max(...lines.map(([key]) => [...key].length));
    const inner = Math.max(...lines.map(([, text]) => [...text].length)) + keyWidth + 6;
    const width = Math.min(canvas.cols - 2, inner + 2);
    const height = lines.length + 4;
    const x = Math.floor((canvas.cols - width) / 2);
    const y = Math.max(0, Math.floor((canvas.rows - height) / 2));
    const g = theme.glyphs;
    for (let row = 0; row < height; row++)
        canvas.put(x, y + row, " ".repeat(width), { bg: colors.paper });
    canvas.put(x, y, `${g.tl}${g.h.repeat(width - 2)}${g.tr}`, {
        fg: colors.accent,
        bg: colors.paper,
    });
    for (let row = 1; row < height - 1; row++) {
        canvas.put(x, y + row, g.v, { fg: colors.accent, bg: colors.paper });
        canvas.put(x + width - 1, y + row, g.v, { fg: colors.accent, bg: colors.paper });
    }
    canvas.put(x, y + height - 1, `${g.bl}${g.h.repeat(width - 2)}${g.br}`, {
        fg: colors.accent,
        bg: colors.paper,
    });

    const room = (from: number) => Math.max(0, width - 2 - from);
    const ellipsis = g.ellipsis;
    canvas.put(x + 3, y + 1, cut(msgs.help.title, room(3), ellipsis), {
        fg: colors.pink,
        bg: colors.paper,
        bold: true,
    });
    lines.forEach(([key, text], i) => {
        canvas.put(x + 3, y + 2 + i, cut(key.padEnd(keyWidth), room(3), ellipsis), {
            fg: colors.accent,
            bg: colors.paper,
            bold: true,
        });
        if (room(5 + keyWidth) > 0)
            canvas.put(x + 5 + keyWidth, y + 2 + i, cut(text, room(5 + keyWidth), ellipsis), {
                fg: colors.text,
                bg: colors.paper,
            });
    });
    canvas.put(x + 3, y + height - 2, cut(msgs.keys.close, room(3), ellipsis), {
        fg: colors.muted,
        bg: colors.paper,
    });
}

/**
 * Draws the tabs and the rule under them.
 *
 * @param canvas - Canvas to draw on; its width decides whether the tab names are shortened
 * @param ctx - Context read for the tab names (msgs.tabs), the colors and the theme glyphs
 * @param tab - Index of the current tab, drawn highlighted
 * @param y - Row of the tab names; the rule goes on the row below
 * @returns The first column and the end column (excluded) of each tab, for clicks
 */
function drawTabs(canvas: Canvas, ctx: Ctx, tab: number, y: number): [number, number][] {
    const { colors, msgs, theme } = ctx;
    const zones: [number, number][] = [];
    let x = 3;

    const full = msgs.tabs.reduce((sum, name, i) => sum + `${i + 1} ${name}`.length + 3, 3);
    const short = full > canvas.cols - 2;
    msgs.tabs.forEach((name, i) => {
        const start = x;
        const current = i === tab;
        const label = short && !current ? `${i + 1}` : `${i + 1} ${name}`;
        x = canvas.put(
            x,
            y,
            ` ${label} `,
            current ? { fg: colors.pink, bg: colors.selBg, bold: true } : { fg: colors.muted },
        );
        canvas.put(
            start,
            y + 1,
            (current ? theme.glyphs.heavy : theme.glyphs.light).repeat(x - start),
            {
                fg: current ? colors.pink : colors.dim,
            },
        );
        zones.push([start, x]);
        x += 1;
    });
    if (x - 1 < canvas.cols - 2)
        canvas.put(x - 1, y + 1, theme.glyphs.light.repeat(canvas.cols - 2 - (x - 1)), {
            fg: colors.dim,
        });
    return zones;
}

/**
 * Draws the whole screen: header, tabs, the view of the current tab and the keys.
 *
 * @param ctx - Everything a view needs
 * @param tab - Index of the current tab, 0 to 5
 * @param cols - Width of the terminal in cells; under MIN_COLS only a short message is drawn
 * @param rows - Height of the terminal in cells; under MIN_ROWS only a short message is drawn
 * @param options - `help` draws the help box; `paused` tags the tab line
 * @returns The canvas and the positions of the tabs, with no tab when the terminal is too small
 */
export function renderFrame(
    ctx: Ctx,
    tab: number,
    cols: number,
    rows: number,
    options: { help?: boolean; paused?: boolean } = {},
): Frame {
    const canvas = new Canvas(cols, rows);
    const { colors, msgs, snap, theme, verdict } = ctx;
    if (cols < MIN_COLS || rows < MIN_ROWS) {
        canvas.put(0, 0, msgs.labels.tooSmall.slice(0, cols), { fg: colors.warn });
        return { canvas, tabRow: -1, tabs: [], mascot: false, list: false };
    }

    const mood = verdict.mood;
    const accent = moodColor(colors, mood);
    const text = msgs.moods[mood];
    const phrase = phraseAt(text.phrases, snap.at);
    const chip =
        mood === "crit" ? { fg: colors.paper, bg: accent, bold: true } : { fg: accent, bold: true };
    const full = rows >= FULL_ROWS && cols >= FULL_COLS;

    const textLeft = 2 + MASCOT_WIDTH + 3;
    const statsRoom = cols - 2 - (textLeft + LOGO_WIDTH + 2);
    const cores = msgs.labels.cores_n(snap.cores.length);
    const model = plain(snap.model);

    // When the processor line is too long, the clock rated in its name goes first
    const modelLine =
        width(`${cores} · ${model}`) <= statsRoom
            ? `${cores} · ${model}`
            : `${cores} · ${model.replace(/\s*@\s*[\d.]+\s*GHz$/i, "")}`;
    const stats = [
        `${plain(snap.host)} · ${snap.kernel} · up ${formatUptime(snap.uptime)}`,
        modelLine,
        `${snap.ghz ? `${snap.ghz.toFixed(1)} GHz · ` : ""}${new Date(snap.at).toLocaleTimeString(ctx.lang === "fr" ? "fr-FR" : "en-GB")}`,
    ];

    let bodyTop: number;
    let tabRow: number;
    let mascot = false;
    if (full) {
        const text0 = textLeft;
        drawMascot(canvas, theme, 2, 0, mood, ctx.anim ? ctx.frame : 0);
        drawLogo(canvas, theme, colors, text0, 0);

        // On fire the banner says it all: the chip gives way to the phrase, and the banner blinks
        if (mood === "crit") canvas.clip(text0, 3, cols - text0 - 2, phrase, { fg: colors.muted });
        else {
            canvas.put(text0, 3, ` ${theme.glyphs.dot} ${text.label} `, chip);
            canvas.clip(
                text0 + text.label.length + 5,
                3,
                cols - (text0 + text.label.length + 7),
                phrase,
                { fg: colors.muted },
            );
        }

        // What does not fit is cut, and nothing is drawn with hardly any room: the logo stays clear
        if (statsRoom >= MIN_STATS) {
            stats.forEach((line, i) => {
                const shown = cut(line, statsRoom, theme.glyphs.ellipsis);
                canvas.put(cols - 2 - width(shown), i, shown, {
                    fg: i === 0 ? colors.muted : colors.text,
                });
            });
        }
        if (mood === "crit") {
            const cause = verdict.cause ?? "temp";
            const memory = snap.memory.total ? snap.memory.used / snap.memory.total : 0;
            const message =
                cause === "temp"
                    ? msgs.banner.temp(snap.temp ?? 0)
                    : cause === "load"
                      ? msgs.banner.load(Math.round(snap.cpu * 100))
                      : msgs.banner.memory(Math.round(memory * 100));
            const off = ctx.anim && ctx.frame % 4 >= 3;
            canvas.put(2, 4, ` ${message}`.padEnd(cols - 4), {
                fg: colors.paper,
                bg: off ? mix(accent, colors.paper, 0.5) : accent,
                bold: true,
            });
        }
        tabRow = 5;
        bodyTop = FULL_HEADER;
        mascot = true;
    } else {
        canvas.put(2, 0, "hotdawg", { fg: colors.accent, bold: true });
        const x = canvas.put(10, 0, ` ${theme.glyphs.dot} ${text.label} `, chip);
        canvas.clip(x + 1, 0, cols - x - 3, phrase, { fg: colors.muted });
        tabRow = 1;
        bodyTop = COMPACT_HEADER;
    }
    const tabs = drawTabs(canvas, ctx, tab, tabRow);
    if (options.paused)
        canvas.put(cols - 12, tabRow, ` ❚❚ pause `, {
            fg: colors.paper,
            bg: colors.warn,
            bold: true,
        });

    const body: Rect = { x: 2, y: bodyTop, w: cols - 4, h: Math.max(0, rows - bodyTop - 2) };
    const views = [drawOverview, drawCpu, drawMemory, drawDisk, drawNetwork, drawProcs];
    views[tab]!(canvas, body, ctx);
    const shown = tab === 5 && snap.available.procs;
    const plan = shown ? planProcs(body, ctx) : undefined;
    const list = plan?.mode === "list";
    drawKeys(canvas, ctx, tab, rows - 1, list);
    if (options.help) drawHelp(canvas, ctx);
    const areas = plan ? procsAreas(body, ctx, plan) : undefined;
    return { canvas, tabRow, tabs, mascot, list, areas };
}
