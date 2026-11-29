import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { History } from "../src/core/history.ts";
import type { Listener, Snapshot } from "../src/core/sample.ts";
import { judge, type Mood, type Verdict } from "../src/core/state.ts";
import { messages } from "../src/i18n/messages.ts";
import { clamp } from "../src/lib/format.ts";
import { ESC, width } from "../src/lib/text.ts";
import { Canvas, colorsOf } from "../src/ui/canvas.ts";
import type { Ctx } from "../src/ui/context.ts";
import { renderFrame } from "../src/ui/frame.ts";
import { drawLogo, LOGO_ROWS, LOGO_WIDTH } from "../src/ui/logo.ts";
import { drawMascot, MASCOT_ROWS } from "../src/ui/mascot.ts";
import { createTheme, type Rgb, type Theme } from "../src/ui/theme.ts";
import { createPulse, type PulseState } from "../src/ui/widgets.ts";

process.env.TZ = "Europe/Paris";

const ROOT = join(import.meta.dirname, "..");
const COLS = 100;
const ROWS = 31;
const CELL_W = 8.4;
const CELL_H = 19;
const FONT_SIZE = 14;
const PAD = 18;

// Filled rects overshoot their cell by this much, in pixels, so two neighbours leave no gap
const SEAM = 0.4;

// Same pace as the animation of the app
const FRAME_MS = 250;

// The hero shows one frame in this many, so the file stays small
const HERO_EVERY = 1;

// Width in columns of the pieces an animation stores once
const BAND = 20;

const NOW = Date.UTC(2026, 10, 25, 17, 30);

/**
 * Converts a Unicode code point to its character.
 *
 * @param code - Code point, such as 0x2588
 * @returns The one-character string
 */
const cp = (code: number) => String.fromCodePoint(code);
const UPPER = cp(0x2580);
const LOWER = cp(0x2584);
const FULL = cp(0x2588);
const LEFT_HALF = cp(0x258c);
const THIN = cp(0x2594);
const HEAVY = cp(0x2501);
const TICK = cp(0x254f);
const DOT = cp(0x25cf);
const SEG_ON = cp(0x25b0);
const SEG_OFF = cp(0x25b1);
const LIGHT_H = cp(0x2500);
const LIGHT_V = cp(0x2502);
const CORNERS = [0x256d, 0x256e, 0x2570, 0x256f].map(cp);

// One to seven eighths, filled from the bottom
const EIGHTHS = [1, 2, 3, 4, 5, 6, 7].map((n) => cp(0x2580 + n));

/**
 * Style of one terminal cell, as the escape codes left it.
 */
interface Pen {
    fg?: Rgb;
    bg?: Rgb;
    bold: boolean;
    dim: boolean;
    strike: boolean;
    inverse: boolean;
}

/**
 * One drawn cell: its character, how many columns it takes, and its style.
 */
interface Cell {
    char: string;
    span: number;
    pen: Pen;
}

/**
 * A theme as a true color terminal would get it.
 *
 * @param dark - Dark or light background
 * @returns A true color theme, with a fixed UTF-8 locale environment so every machine draws the same glyphs
 */
function theme(dark: boolean): Theme {
    const stream = { isTTY: true, getColorDepth: () => 24 } as unknown as NodeJS.WriteStream;
    return createTheme(stream, {
        dark,
        env: { LANG: "en_US.UTF-8", TERM: "xterm-256color", FORCE_COLOR: "3" },
    });
}

/**
 * Where the machine is at one moment of the story the pictures tell.
 */
interface Moment {
    load: number;
    temp: number;
    used: number;
}

// The story: a calm machine, then a build starts and the room catches fire, steady in each phase
const STORY: [number, Moment][] = [
    [0, { load: 0.12, temp: 46, used: 5.2 }],
    [14, { load: 0.82, temp: 78, used: 9.2 }],
    [28, { load: 0.98, temp: 94, used: 12.4 }],
];
const FRAMES = 42;

const MB = 2 ** 20;
const HOUR = 3600;
const DAY = 86_400;

// The ports a developer's machine keeps open, the same on every run, two of them left alone
const LISTENERS: Listener[] = [
    {
        pid: 3301,
        ports: [3000, 3001],
        name: "next dev",
        mem: 410 * MB,
        since: 2 * HOUR + 14 * 60,
        project: "blog",
        tool: "VS Code",
        alone: false,
    },
    {
        pid: 3398,
        ports: [5173],
        name: "vite",
        mem: 190 * MB,
        since: 47 * 60,
        project: "dashboard",
        tool: "VS Code",
        alone: false,
    },
    {
        pid: 3355,
        ports: [4321],
        name: "astro dev",
        mem: 360 * MB,
        since: HOUR + 12 * 60,
        project: "docs",
        tool: "VS Code",
        alone: false,
    },
    {
        pid: 3188,
        ports: [4000],
        name: "node serve.mjs",
        mem: 85 * MB,
        since: DAY + 4 * HOUR,
        project: "sandbox/preview",
        tool: "Claude Code",
        alone: true,
    },
    {
        pid: 2790,
        ports: [5432],
        name: "postgres",
        mem: 120 * MB,
        since: 2 * DAY + 18 * HOUR,
        project: "~",
        tool: "systemd",
        alone: false,
    },
    {
        pid: 2801,
        ports: [6379],
        name: "redis-server",
        mem: 28 * MB,
        since: 2 * DAY + 18 * HOUR,
        project: "~",
        tool: "systemd",
        alone: false,
    },
    {
        pid: 3410,
        ports: [8000],
        name: "python3 manage.py",
        mem: 150 * MB,
        since: HOUR + 5 * 60,
        project: "api",
        tool: "tmux",
        alone: false,
    },
    {
        pid: 3422,
        ports: [8080],
        name: "tsx watch",
        mem: 240 * MB,
        since: 3 * HOUR + 2 * 60,
        project: "gateway",
        tool: "tmux",
        alone: false,
    },
    {
        pid: 3433,
        ports: [1025, 8025],
        name: "mailpit",
        mem: 40 * MB,
        since: 3 * HOUR + 2 * 60,
        project: "gateway",
        tool: "tmux",
        alone: false,
    },
    {
        pid: 3501,
        ports: [8888],
        name: "jupyter-lab",
        mem: 420 * MB,
        since: 6 * HOUR + 12 * 60,
        project: "notebooks",
        tool: "VS Code",
        alone: false,
    },
    {
        pid: 2956,
        ports: [9222],
        name: "chrome (headless)",
        mem: 310 * MB,
        since: 3 * HOUR + 41 * 60,
        project: "e2e",
        alone: true,
    },
    {
        pid: 3612,
        ports: [6006],
        name: "storybook dev",
        mem: 380 * MB,
        since: 22 * 60,
        project: "design-system",
        tool: "VS Code",
        alone: false,
    },
].sort((a, b) => a.ports[0]! - b.ports[0]!);

/**
 * Finds the state of the machine at a step of the story.
 *
 * @param step - Frame number
 * @returns Load, temperature and memory of the phase the step falls in
 */
function moment(step: number): Moment {
    const phase = [...STORY].reverse().find(([at]) => at <= step) ?? STORY[0]!;
    return phase[1];
}

/**
 * Builds the measures of the machine at a step of the story, the same on every run.
 *
 * @param step - Frame number
 * @returns A snapshot with 8 cores, two disks, two interfaces and a battery
 */
function machine(step: number): Snapshot {
    const state = moment(step);

    // Loads move in steps of 4 %, so a gauge does not change at every frame
    const cores = Array.from({ length: 8 }, (_, i) =>
        clamp(
            Math.round((state.load + 0.14 * Math.sin(i * 1.9) * (1 - state.load * 0.6)) * 25) / 25,
        ),
    );
    const cpu = cores.reduce((a, b) => a + b, 0) / cores.length;

    // Rates change every fourth frame, so the curves do not redraw at each one
    const wave = (period: number, shift: number) => {
        const n = Math.floor(step / 4);
        return 0.5 + 0.3 * Math.sin(n / period + shift) + 0.2 * Math.sin(n * 1.7 + shift * 3);
    };
    return {
        at: NOW + step * FRAME_MS,
        host: "laptop",
        kernel: "Linux 6.8.0",
        model: "AMD Ryzen 7 5800U",
        uptime: 3 * 86_400 + 5 * 3600 + 20 * 60,
        cores,
        cpu,
        ghz: Math.round((1.9 + cpu * 2.4) * 10) / 10,
        load: [cpu * 8, cpu * 7.2, cpu * 5.5],
        temp: Math.round(state.temp / 2) * 2,
        gpu: 0.05 + cpu * 0.3,
        memory: {
            total: 16 * 2 ** 30,
            used: Math.round(state.used * 2.5) * 0.4 * 2 ** 30,
            cache: 3.2 * 2 ** 30,
            free: (16 - Math.round(state.used * 2.5) * 0.4 - 3.2) * 2 ** 30,
            swapTotal: 4 * 2 ** 30,
            swapUsed: 0.3 * 2 ** 30,
        },
        down: 40_000 + wave(7, 0) * 900_000,
        up: 8_000 + wave(5, 2) * 160_000,
        ifaces: [
            { name: "wlp2s0", address: "192.168.1.24", rx: 14.2 * 2 ** 30, tx: 1.8 * 2 ** 30 },
            { name: "enp3s0", rx: 0, tx: 0 },
        ],
        mounts: [
            { device: "nvme0n1p2", path: "/", used: 182 * 2 ** 30, total: 468 * 2 ** 30 },
            { device: "nvme0n1p1", path: "/boot/efi", used: 6.1 * 2 ** 20, total: 511 * 2 ** 20 },
        ],
        read: 200_000 + wave(9, 1) * 6_000_000,
        write: 100_000 + wave(6, 3) * 2_500_000,
        procs: [
            { pid: 4182, name: "cargo", cpu: 0.2 + state.load * 3.1, mem: 1.4 * 2 ** 30 },
            { pid: 4190, name: "rustc", cpu: 0.1 + state.load * 2.2, mem: 2.1 * 2 ** 30 },
            { pid: 2214, name: "firefox", cpu: 0.05 + state.load * 0.5, mem: 1.1 * 2 ** 30 },
            { pid: 1893, name: "code", cpu: 0.04 + state.load * 0.3, mem: 640 * 2 ** 20 },
            { pid: 912, name: "Xorg", cpu: 0.03 + state.load * 0.15, mem: 310 * 2 ** 20 },
            { pid: 3301, name: "node", cpu: 0.02 + state.load * 0.12, mem: 280 * 2 ** 20 },
            { pid: 1204, name: "pipewire", cpu: 0.01 + state.load * 0.05, mem: 42 * 2 ** 20 },
            { pid: 1, name: "systemd", cpu: 0.002, mem: 18 * 2 ** 20 },
        ],
        listeners: LISTENERS,
        battery: { level: 0.82, charging: true },
        available: {
            temp: true,
            net: true,
            disk: true,
            procs: true,
            ports: true,
            battery: true,
            gpu: true,
        },
    };
}

/**
 * Plays the story from the start, frame after frame, the way the app would live it.
 */
class Story {
    private readonly pulse: PulseState = createPulse();
    private readonly curves = {
        cpu: new History(),
        ram: new History(),
        down: new History(),
        up: new History(),
        read: new History(),
        write: new History(),
        cores: Array.from({ length: 8 }, () => new History(60)),
    };
    private verdict: Verdict = { mood: "calm" };
    private step = 0;
    private readonly paint: Theme;

    /**
     * Starts a story with a short history already behind it.
     *
     * @param dark - Dark or light background
     */
    constructor(dark: boolean) {
        this.paint = theme(dark);
        for (let i = -60; i < 0; i++) this.record(machine(i));
    }

    /**
     * Pushes the measures of a snapshot into the curves.
     *
     * @param snap - Snapshot whose cpu, memory, network, disk and core loads are kept
     */
    private record(snap: Snapshot): void {
        const { curves } = this;
        curves.cpu.push(snap.cpu);
        curves.ram.push(snap.memory.used / snap.memory.total);
        curves.down.push(snap.down);
        curves.up.push(snap.up);
        curves.read.push(snap.read);
        curves.write.push(snap.write);
        snap.cores.forEach((load, i) => curves.cores[i]!.push(load));
    }

    /**
     * Draws the next frame.
     *
     * @param tab - Tab to show
     * @param rows - Height of the frame
     * @returns Painted lines and the mood of the frame
     */
    next(tab: number, rows = ROWS): { lines: string[]; mood: Mood } {
        const snap = machine(this.step);
        if (this.step % 4 === 0) this.record(snap);
        this.verdict = judge(snap, this.verdict.mood);
        this.pulse.offset++;
        const ctx: Ctx = {
            theme: this.paint,
            colors: colorsOf(this.paint),
            msgs: messages("en"),
            lang: "en",
            snap,
            curves: this.curves,
            verdict: this.verdict,
            frame: this.step,
            anim: true,
            pulse: this.pulse,
            procs: snap.procs,
            listeners: snap.listeners,
            selected: 1,
            sort: "cpu",
        };
        const frame = renderFrame(ctx, tab, COLS, rows);
        this.step++;
        return { lines: frame.canvas.lines(this.paint), mood: this.verdict.mood };
    }

    /**
     * Skips frames without drawing them.
     *
     * @param to - Frame number to reach
     * @param tab - Tab the skipped frames would show
     */
    skipTo(to: number, tab: number): void {
        while (this.step < to) this.next(tab);
    }

    /**
     * The theme the frames are painted with.
     *
     * @returns The theme given at construction
     */
    get theme(): Theme {
        return this.paint;
    }
}

/**
 * Applies the codes of one SGR escape sequence to a pen.
 *
 * @param pen - Current style, changed in place
 * @param params - Numbers between the brackets, such as "1;38;2;255;0;0"
 */
function applySgr(pen: Pen, params: string): void {
    const codes = (params || "0").split(";").map(Number);
    for (let i = 0; i < codes.length; i++) {
        const code = codes[i]!;
        if (code === 0)
            Object.assign(pen, {
                fg: undefined,
                bg: undefined,
                bold: false,
                dim: false,
                strike: false,
                inverse: false,
            });
        else if (code === 1) pen.bold = true;
        else if (code === 2) pen.dim = true;
        else if (code === 7) pen.inverse = true;
        else if (code === 9) pen.strike = true;
        else if ((code === 38 || code === 48) && codes[i + 1] === 2) {
            const rgb = codes.slice(i + 2, i + 5) as Rgb;
            if (code === 38) pen.fg = rgb;
            else pen.bg = rgb;
            i += 4;
        }
    }
}

/**
 * Splits a painted line into cells.
 *
 * @param text - One line of the frame, with escape codes
 * @returns Its cells, in order
 */
function cells(text: string): Cell[] {
    const out: Cell[] = [];
    const pen: Pen = { bold: false, dim: false, strike: false, inverse: false };
    const sgr = new RegExp(String.raw`^${ESC}\[([\d;]*)m`);
    let rest = text;
    while (rest.length > 0) {
        const match = sgr.exec(rest);
        if (match) {
            applySgr(pen, match[1]!);
            rest = rest.slice(match[0].length);
            continue;
        }
        const char = String.fromCodePoint(rest.codePointAt(0)!);
        rest = rest.slice(char.length);
        out.push({ char, span: Math.max(1, width(char)), pen: { ...pen } });
    }
    return out;
}

/**
 * Writes a color for SVG.
 *
 * @param rgb - Red, green and blue
 * @returns Such as "#ff8040"
 */
function hex(rgb: Rgb): string {
    return `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Escapes text for an SVG text node.
 *
 * @param text - Raw text
 * @returns The text with &, < and > escaped
 */
function escapeXml(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Draws a block, line or corner character as shapes, so it looks the same in any font.
 * Other characters are left to the text.
 *
 * @param char - Character of the cell
 * @param x - Left of the cell
 * @param y - Top of the cell
 * @param color - Foreground color
 * @returns SVG elements, or undefined for a plain character
 */
function shape(char: string, x: number, y: number, color: string): string | undefined {
    const w = CELL_W;
    const h = CELL_H;
    const over = SEAM;
    const line = (d: string) => `<path d="${d}" stroke="${color}" stroke-width="1.2" fill="none"/>`;
    if (char === UPPER)
        return `<rect x="${x}" y="${y}" width="${w + over}" height="${h / 2 + over}" fill="${color}"/>`;
    if (char === LOWER)
        return `<rect x="${x}" y="${y + h / 2}" width="${w + over}" height="${h / 2 + over}" fill="${color}"/>`;
    if (char === FULL)
        return `<rect x="${x}" y="${y}" width="${w + over}" height="${h + over}" fill="${color}"/>`;
    if (char === LEFT_HALF)
        return `<rect x="${x}" y="${y}" width="${w / 2}" height="${h}" fill="${color}"/>`;
    const eighth = EIGHTHS.indexOf(char) + 1;
    if (eighth > 0) {
        const part = (h * eighth) / 8;
        return `<rect x="${x}" y="${y + h - part}" width="${w + over}" height="${part + over}" fill="${color}"/>`;
    }
    if (char === THIN)
        return `<rect x="${x}" y="${y}" width="${w}" height="${h / 8}" fill="${color}"/>`;
    if (char === HEAVY)
        return `<rect x="${x}" y="${y + h / 2 - 1.5}" width="${w}" height="3" fill="${color}"/>`;
    if (char === SEG_ON || char === SEG_OFF) {
        const top = y + h * 0.36;
        const bottom = y + h * 0.64;
        const d = `M${x + 2.4} ${top}H${x + w}L${x + w - 2.4} ${bottom}H${x}Z`;
        return char === SEG_ON
            ? `<path d="${d}" fill="${color}"/>`
            : `<path d="${d}" fill="none" stroke="${color}" stroke-width="0.8"/>`;
    }
    if (char === DOT) return `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="3" fill="${color}"/>`;
    const cx = x + w / 2;
    const cy = y + h / 2;
    if (char === TICK)
        return line(`M${cx} ${y + 1}V${y + h - 1}`).replace("/>", ' stroke-dasharray="3 2"/>');
    if (char === LIGHT_H) return line(`M${x} ${cy}H${x + w}`);
    if (char === LIGHT_V) return line(`M${cx} ${y}V${y + h}`);
    const r = w / 2;
    if (char === CORNERS[0])
        return line(`M${x + w} ${cy}H${cx + r}A${r} ${r} 0 0 0 ${cx} ${cy + r}V${y + h}`);
    if (char === CORNERS[1])
        return line(`M${x} ${cy}H${cx - r}A${r} ${r} 0 0 1 ${cx} ${cy + r}V${y + h}`);
    if (char === CORNERS[2])
        return line(`M${x + w} ${cy}H${cx + r}A${r} ${r} 0 0 1 ${cx} ${cy - r}V${y}`);
    if (char === CORNERS[3])
        return line(`M${x} ${cy}H${cx - r}A${r} ${r} 0 0 0 ${cx} ${cy - r}V${y}`);
    return undefined;
}

/**
 * Draws painted rows as SVG elements, inside an optional window of columns.
 *
 * @param lines - Rows to draw, one painted string each
 * @param paint - Theme of the frame, for the default colors
 * @param fromCol - First column drawn; the ones before are dropped
 * @param cols - Number of columns drawn
 * @param firstRow - Row of the picture where the first line goes
 * @returns One string of SVG elements joined by newlines, with no svg wrapper
 */
function draw(lines: string[], paint: Theme, fromCol = 0, cols = COLS, firstRow = 0): string {
    const background = hex(paint.rgb("paper"));
    const text = hex(paint.rgb("text"));
    const parts: string[] = [];
    lines.forEach((row, r) => {
        const y = PAD + (firstRow + r) * CELL_H;
        let col = -fromCol;
        let run: { x: number; cells: number; text: string; key: string; attrs: string } | undefined;
        const flush = () => {
            if (run && run.text.trim()) {
                parts.push(
                    `<text x="${run.x}" y="${y + CELL_H * 0.74}" textLength="${run.cells * CELL_W}" lengthAdjust="spacingAndGlyphs"${run.attrs}>${escapeXml(run.text)}</text>`,
                );
            }
            run = undefined;
        };
        for (const cell of cells(row)) {
            if (col < 0 || col + cell.span > cols) {
                flush();
                col += cell.span;
                continue;
            }
            const x = PAD + col * CELL_W;
            let fg = cell.pen.fg ? hex(cell.pen.fg) : text;
            let bg = cell.pen.bg ? hex(cell.pen.bg) : undefined;
            if (cell.pen.inverse) [fg, bg] = [bg ?? background, fg];
            if (bg)
                parts.push(
                    `<rect x="${x}" y="${y}" width="${cell.span * CELL_W + SEAM}" height="${CELL_H}" fill="${bg}"/>`,
                );

            // Spaces only move the column, so no viewer can collapse them
            if (cell.char === " ") {
                flush();
                col += cell.span;
                continue;
            }
            const drawn = shape(cell.char, x, y, fg);
            const opacity = cell.pen.dim ? ' fill-opacity="0.6"' : "";
            if (drawn) {
                flush();
                parts.push(cell.pen.dim ? `<g opacity="0.6">${drawn}</g>` : drawn);
            } else {
                const weight = cell.pen.bold ? ' font-weight="bold"' : "";
                const strike = cell.pen.strike ? ' text-decoration="line-through"' : "";
                const attrs = ` fill="${fg}"${weight}${opacity}${strike}`;
                if (!run || run.key !== attrs) {
                    flush();
                    run = { x, cells: 0, text: "", key: attrs, attrs };
                }
                run.text += cell.char;
                run.cells += cell.span;
            }
            col += cell.span;
        }
        flush();
    });
    return parts.join("\n");
}

/**
 * Wraps drawn elements in an SVG picture of a terminal window.
 *
 * @param picture - Size of the window in cells, and what it shows
 * @param picture.rows - Height in rows
 * @param picture.cols - Width in columns
 * @param picture.label - Text for screen readers
 * @param picture.inner - SVG elements, from draw or animate
 * @param paint - Theme of the frame, for the background
 * @returns A complete standalone SVG document ending in a newline, with a rounded-corner background
 */
function svg(
    picture: { rows: number; cols: number; label: string; inner: string },
    paint: Theme,
): string {
    const outW = Math.round(picture.cols * CELL_W + PAD * 2);
    const outH = Math.round(picture.rows * CELL_H + PAD * 2);
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outW} ${outH}" width="${outW}" height="${outH}" role="img" aria-label="${escapeXml(picture.label)}">`,
        `<rect width="${outW}" height="${outH}" rx="10" fill="${hex(paint.rgb("paper"))}"/>`,

        // Snap the filled rects to the pixels so a scaled picture shows no seam; text stays smooth
        `<style>g rect{shape-rendering:crispEdges}</style>`,
        `<g font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-size="${FONT_SIZE}" xml:space="preserve">`,
        picture.inner,
        "</g>",
        "</svg>",
        "",
    ].join("\n");
}

/**
 * Plays frames in a loop with CSS animations. Each row is cut in bands of columns, on
 * columns blank in every frame so no word is split, and a band that stays the same over
 * several frames is drawn once and shown for that stretch only, which keeps the file small.
 *
 * @param frames - Rows of each frame and how long it stays, in ms
 * @param paint - Theme of the frames, for the default colors
 * @returns The SVG elements, with their style sheet
 */
function animate(frames: { lines: string[]; ms: number }[], paint: Theme): string {
    const totalMs = frames.reduce((sum, frame) => sum + frame.ms, 0);
    const starts: number[] = [];
    frames.reduce((at, frame) => {
        starts.push(at);
        return at + frame.ms;
    }, 0);
    const percent = (ms: number) => Number(((ms / totalMs) * 100).toFixed(3));
    const classes = new Map<string, string>();
    const styles: string[] = [];
    const groups: string[] = [];

    // Shows elements from frame i to frame j, one class per stretch
    const show = (elements: string, i: number, j: number) => {
        if (i === 0 && j === frames.length) return elements;
        const from = percent(starts[i]!);
        const to = j === frames.length ? 100 : percent(starts[j]!);
        const key = `${from}-${to}`;
        let name = classes.get(key);
        if (!name) {
            name = `f${classes.size}`;
            classes.set(key, name);
            const shown = from === 0 ? "0%{opacity:1}" : `0%{opacity:0}${from}%{opacity:1}`;
            const hidden = to === 100 ? "" : `${to}%{opacity:0}`;
            styles.push(
                `@keyframes ${name}{${shown}${hidden}}`,
                `.${name}{opacity:0;animation:${name} ${totalMs}ms step-end infinite}`,
            );
        }
        return `<g class="${name}">${elements}</g>`;
    };
    const rows = Math.max(...frames.map((frame) => frame.lines.length));
    for (let r = 0; r < rows; r++) {
        const blank = Array.from({ length: COLS }, () => true);
        for (const frame of frames) {
            let col = 0;
            for (const cell of cells(frame.lines[r] ?? "")) {
                for (let c = col; c < col + cell.span && c < COLS; c++)
                    blank[c] &&= cell.char === " ";
                col += cell.span;
            }
        }
        const cuts = [0];
        for (let at = BAND; at < COLS; at += BAND) {
            const near = [...Array(BAND / 2).keys()]
                .flatMap((d) => [at + d, at - d])
                .find((c) => c > cuts.at(-1)! && c < COLS && blank[c]);
            if (near !== undefined && !cuts.includes(near)) cuts.push(near);
        }
        cuts.push(COLS);
        for (let k = 0; k + 1 < cuts.length; k++) {
            const left = cuts[k]!;
            const cols = cuts[k + 1]! - left;
            const bands = frames.map((frame) => draw([frame.lines[r] ?? ""], paint, left, cols, r));
            const moved = (drawn: string) =>
                left === 0 ? drawn : `<g transform="translate(${left * CELL_W} 0)">${drawn}</g>`;
            let i = 0;
            while (i < frames.length) {
                const drawn = bands[i]!;
                let j = i + 1;
                while (j < frames.length && bands[j] === drawn) j++;
                if (drawn) groups.push(show(moved(drawn), i, j));
                i = j;
            }
        }
    }
    return [`<style>${styles.join("")}</style>`, ...groups].join("\n");
}

// With --check nothing is written: the pictures are only compared with assets/
const CHECK = process.argv.includes("--check");
const stale: string[] = [];

/**
 * Writes one picture to assets/, or with --check compares it with the one there.
 *
 * @param name - File name, without the extension
 * @param picture - Full SVG text, compared with the existing file under --check
 */
function save(name: string, picture: string): void {
    const file = join(ROOT, "assets", `${name}.svg`);
    if (CHECK) {
        let current = "";
        try {
            current = readFileSync(file, "utf8");
        } catch {
            // A missing file is as stale as a different one
        }
        if (current !== picture) stale.push(`assets/${name}.svg`);
        return;
    }
    writeFileSync(file, picture);
    console.log(`assets/${name}.svg ${Math.round(picture.length / 1024)} kB`);
}

/**
 * Renders the animation of the README.
 * The machine goes from calm to hot to critical, and the dog, the flames, the pulse and the
 * banner follow.
 *
 * @param dark - Dark or light background
 */
function hero(dark: boolean): void {
    const story = new Story(dark);
    const frames = Array.from({ length: FRAMES / HERO_EVERY }, () => {
        const { lines } = story.next(0);
        for (let i = 1; i < HERO_EVERY; i++) story.next(0);
        return { lines, ms: FRAME_MS * HERO_EVERY };
    });
    const label =
        "hotdawg: the machine goes from calm to hot to critical, and the dog and the flames follow";
    save(
        `hero-${dark ? "dark" : "light"}`,
        svg({ rows: ROWS, cols: COLS, label, inner: animate(frames, story.theme) }, story.theme),
    );
}

/**
 * Renders a still part of the story.
 *
 * @param name - File name, without the extension
 * @param label - Text for screen readers
 * @param step - Frame of the story to draw
 * @param tab - Tab to show
 * @param crop - First and last row kept
 * @param rows - Height of the frame the rows are cut from
 */
function still(
    name: string,
    label: string,
    step: number,
    tab: number,
    crop: [number, number],
    rows = ROWS,
): void {
    const story = new Story(true);
    story.skipTo(step, tab);
    const lines = story.next(tab, rows).lines.slice(crop[0], crop[1] + 1);
    save(
        name,
        svg(
            { rows: lines.length, cols: COLS, label, inner: draw(lines, story.theme) },
            story.theme,
        ),
    );
}

/**
 * Renders the three moods, one under the other: the header only.
 */
function moods(): void {
    const parts: string[] = [];
    let paint: Theme | undefined;
    let rows = 0;
    for (const step of [4, 20, 36]) {
        const story = new Story(true);
        story.skipTo(step, 0);
        const lines = story.next(0).lines.slice(0, 6);
        paint = story.theme;
        parts.push(draw(lines, paint, 0, COLS, rows));
        rows += lines.length + 1;
    }
    save(
        "moods",
        svg(
            {
                rows: rows - 1,
                cols: COLS,
                label: "The three moods: all good, this is fine, this is NOT fine",
                inner: parts.join("\n"),
            },
            paint!,
        ),
    );
}

/**
 * Renders the logo at the top of the README.
 * It is the calm dog beside the name as in the header of the app, drawn from src/ui with one rect
 * per pixel, on a transparent background so it sits on the page.
 *
 * @param dark - Dark or light background
 */
function readmeLogo(dark: boolean): void {
    const paint = theme(dark);

    // The dog without the sides left for flames: columns 3 to 10 of the sprite, shifted left
    const head = { from: 3, width: 8 };
    const gap = 2;
    const canvas = new Canvas(head.width + gap + LOGO_WIDTH, Math.max(LOGO_ROWS, MASCOT_ROWS));
    drawMascot(canvas, paint, -head.from, 0, "calm", 0);
    drawLogo(canvas, paint, colorsOf(paint), head.width + gap, 0);
    const ink: string[] = [];
    const num = (value: number) => Number(value.toFixed(2));
    canvas.lines(paint).forEach((row, r) => {
        let col = 0;
        for (const cell of cells(row)) {
            const fg = cell.pen.fg ? hex(cell.pen.fg) : undefined;
            const bg = cell.pen.bg ? hex(cell.pen.bg) : undefined;

            // A half block carries two pixels: the ink on one half, the background on the other
            const top = cell.char === LOWER ? bg : cell.char === " " ? bg : fg;
            const bottom = cell.char === UPPER ? bg : cell.char === " " ? bg : fg;
            [top, bottom].forEach((color, half) => {
                if (!color) return;
                const x = num((col + 1) * CELL_W);
                const y = num(((r * 2 + half + 1) * CELL_H) / 2);
                ink.push(
                    `<rect x="${x}" y="${y}" width="${num(CELL_W + SEAM)}" height="${num(CELL_H / 2 + SEAM)}" fill="${color}"/>`,
                );
            });
            col += cell.span;
        }
    });
    const outW = Math.round((canvas.cols + 2) * CELL_W);
    const outH = Math.round((canvas.rows + 1) * CELL_H);
    save(
        `logo-${dark ? "dark" : "light"}`,
        [
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outW} ${outH}" width="${outW}" height="${outH}" shape-rendering="crispEdges" role="img" aria-label="hotdawg">`,
            ...ink,
            "</svg>",
            "",
        ].join("\n"),
    );
}

readmeLogo(true);
readmeLogo(false);

hero(true);
hero(false);

moods();

still("cpu", "The CPU tab: one vertical bar per core", 34, 1, [7, 28]);
still("network", "The network tab: receive above, send below", 34, 4, [7, 23]);
still(
    "processes",
    "The processes tab: the busiest processes, the ports they listen on, and who left a server running",
    34,
    5,
    [7, 36],
    37,
);

if (stale.length > 0) {
    console.error(`Out of date: ${stale.join(", ")}\nRun npm run screenshots and commit them.`);
    process.exitCode = 1;
}
