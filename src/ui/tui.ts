import type { Key } from "node:readline";

import { History } from "../core/history.ts";
import { nextSort, type SortKey, sortProcs } from "../core/procs.ts";
import type { Listener, Proc, Sampler, Snapshot } from "../core/sample.ts";
import { createSmoother } from "../core/smooth.ts";
import { judge, type Mood, type Thresholds, type Verdict } from "../core/state.ts";
import type { Messages } from "../i18n/messages.ts";
import type { Lang } from "../lib/format.ts";

import { colorsOf } from "./canvas.ts";
import type { Ctx, Curves, Focus, Target } from "./context.ts";
import { type Frame, renderFrame } from "./frame.ts";
import { createInput } from "./input.ts";
import type { MouseEvent } from "./mouse.ts";
import { createScreen } from "./screen.ts";
import { createTheme, darkFromEnv, probeDark, type Theme } from "./theme.ts";
import { beatPeriod, createPulse } from "./widgets.ts";

// Time between two animation frames: four a second, enough for a pulse and a blink
const FRAME_MS = 250;

// Pause before the first reading, so the first loads and rates are measured over some time
const PRIME_MS = 300;

// Tabs whose view lists processes, which are read only when shown
const NEEDS_PROCS = new Set([0, 2, 5]);

// The overview shows only three processes, so its list can be older than the full table
const OVERVIEW_PROCS_MS = 5000;

// Readings kept for each core: what the CPU tab draws in each tile
const CORE_HISTORY = 120;

// Rows a turn of the wheel moves the selection by
const WHEEL_ROWS = 3;

/**
 * What the interface needs to start.
 *
 * The sampler is where the measures come from and msgs holds the texts in the language lang. The
 * anim flag turns on the pulse and the mascot animation. The interval is the time between two
 * measures in milliseconds, and limits holds the thresholds that decide the mood. The dark flag
 * forces a dark or a light palette; when it is absent the background of the terminal is asked for.
 */
export interface TuiOptions {
    sampler: Sampler;
    msgs: Messages;
    lang: Lang;
    anim: boolean;
    interval: number;
    limits: Thresholds;
    dark?: boolean;
}

/**
 * What the interface leaves behind when the user quits.
 *
 * The mood is the last one the machine was in, and the theme is the one the interface used, so
 * what is printed afterwards looks like it.
 */
export interface TuiResult {
    mood: Mood;
    theme: Theme;
}

/**
 * Creates the curves of the measures that are drawn over time.
 *
 * @returns One empty history per measure, and no history yet for the cores, added as they appear
 */
export function createCurves(): Curves {
    return {
        cpu: new History(),
        ram: new History(),
        down: new History(),
        up: new History(),
        read: new History(),
        write: new History(),
        cores: [],
    };
}

/**
 * Adds a measure to the curves.
 *
 * @param curves - Curves to feed, one point is pushed on each of them
 * @param snap - Latest measures; the memory is stored as a share of its total, 0 when unknown
 */
export function record(curves: Curves, snap: Snapshot): void {
    curves.cpu.push(snap.cpu);
    curves.ram.push(snap.memory.total ? snap.memory.used / snap.memory.total : 0);
    curves.down.push(snap.down);
    curves.up.push(snap.up);
    curves.read.push(snap.read);
    curves.write.push(snap.write);
    snap.cores.forEach((load, i) => {
        curves.cores[i] ??= new History(CORE_HISTORY);
        curves.cores[i].push(load);
    });
}

/**
 * Waits for a while.
 *
 * @param ms - Time to wait, in milliseconds
 * @returns A promise that resolves once the delay has passed
 */
export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs the full-screen interface until the user quits.
 *
 * Measures are taken every `interval`; frames are drawn on demand (a key, a resize, a new
 * measure) and, when animations are on, every 250 ms so the pulse scrolls and the dog moves.
 * The terminal is restored on every way out, signals and crashes included.
 *
 * @param options - Sampler, texts, animation flag, measure interval in ms, thresholds and palette
 * @returns The last mood and the theme, once the terminal has been restored after the user quit
 */
export async function runTui(options: TuiOptions): Promise<TuiResult> {
    const stdin = process.stdin;
    const stdout = process.stdout;
    const dark = options.dark ?? (await probeDark(stdin, stdout)) ?? darkFromEnv();
    const theme = createTheme(stdout, { dark });
    const colors = colorsOf(theme);
    const screen = createScreen(stdout, { mouse: true });
    const curves = createCurves();
    const pulse = createPulse();

    // Two readings a moment apart, so the first frame already shows real loads
    const smooth = createSmoother();
    options.sampler.sample({ procs: true });
    await sleep(PRIME_MS);
    let snap = smooth(options.sampler.sample({ procs: true }));
    record(curves, snap);

    let verdict: Verdict = judge(snap, "calm", options.limits);
    let tab = 0;
    let paused = false;
    let help = false;
    let selected = 0;

    // Process the selection sticks to: the list is sorted at every reading, the highlight follows
    let followed: number | undefined;

    let listeners: Listener[] = [];
    let listSelected = 0;
    let listFollowed: number | undefined;

    // Whether the ports were read once: while paused on a first visit, none has been
    let portsRead = false;
    let focus: Focus = "procs";
    let sort: SortKey = "cpu";
    let confirm: Target | undefined;
    let notice: string | undefined;
    let noticeTimer: NodeJS.Timeout | undefined;
    let frameCount = 0;
    let frame: Frame | undefined;
    let procs: Proc[] = sortProcs(snap.procs, sort);
    followed = procs[0]?.pid;

    const context = (): Ctx => ({
        theme,
        colors,
        msgs: options.msgs,
        lang: options.lang,
        snap,
        curves,
        verdict,
        frame: frameCount,
        anim: options.anim,
        pulse,
        procs,
        selected,
        sort,
        listeners,
        focus,
        listSelected,
        portsRead,
        confirm,
        notice,
    });

    const draw = () => {
        const { cols, rows } = screen.size();
        frame = renderFrame(context(), tab, cols, rows, { help, paused });
        screen.draw(frame.canvas.lines(theme));
    };

    const say = (text: string) => {
        notice = text;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => {
            notice = undefined;
            draw();
        }, 4000);
    };

    const refreshProcs = () => {
        procs = sortProcs(
            snap.procs.filter((proc) => proc.pid !== process.pid),
            sort,
        );

        const index = procs.findIndex((proc) => proc.pid === followed);
        selected = index >= 0 ? index : Math.min(selected, Math.max(0, procs.length - 1));
        followed = procs[selected]?.pid;

        // Ports are read on their tab only: elsewhere the list is kept as it was
        if (tab !== 5) return;
        listeners = snap.listeners;
        const at = listeners.findIndex((listener) => listener.pid === listFollowed);
        listSelected = at >= 0 ? at : Math.min(listSelected, Math.max(0, listeners.length - 1));
        listFollowed = listeners[listSelected]?.pid;
    };

    // The keys act on the list of ports only while it is on screen
    const active = (): Focus => (focus === "ports" && frame?.list ? "ports" : "procs");

    const select = (index: number, list: Focus = active()) => {
        if (list === "ports") {
            listSelected = Math.max(0, Math.min(listeners.length - 1, index));
            listFollowed = listeners[listSelected]?.pid;
            return;
        }
        selected = Math.max(0, Math.min(procs.length - 1, index));
        followed = procs[selected]?.pid;
    };

    const move = (rows: number, list: Focus = active()) =>
        select((list === "ports" ? listSelected : selected) + rows, list);

    const listAt = (y: number): { list: Focus; index?: number } | undefined => {
        const areas = frame?.areas;
        if (!areas) return undefined;
        const { ports, procs: table } = areas;

        // The section starts at its rule, two rows above its first item; the table, at its header
        if (ports && y >= ports.y - 2 && y < ports.y + ports.rows) {
            return { list: "ports", index: y >= ports.y ? ports.first + y - ports.y : undefined };
        }
        if (y >= table.y - 1 && y < table.y + table.rows) {
            return { list: "procs", index: y >= table.y ? table.first + y - table.y : undefined };
        }
        return undefined;
    };

    const measure = () => {
        if (paused) return;
        snap = smooth(
            options.sampler.sample({
                procs: NEEDS_PROCS.has(tab),
                procsEvery: tab === 0 ? OVERVIEW_PROCS_MS : undefined,
                ports: tab === 5,
            }),
        );
        record(curves, snap);
        verdict = judge(snap, verdict.mood, options.limits);
        refreshProcs();
        if (tab === 5) portsRead = true;
        if (!options.anim) pulse.offset += beatPeriod(snap.cpu);
        draw();
    };

    const animate = () => {
        // Only the overview has a pulse and only a header with the mascot moves: the rest waits
        if (paused || (tab !== 0 && !frame?.mascot)) return;
        frameCount++;
        if (tab === 0) pulse.offset++;
        draw();
    };

    const switchTab = (next: number) => {
        const count = options.msgs.tabs.length;
        tab = (next + count) % count;
        confirm = undefined;
        if (NEEDS_PROCS.has(tab) && snap.procs.length === 0) measure();

        // The ports are read only on their tab: the first look at it should not wait a period
        else if (tab === 5 && snap.listeners.length === 0) measure();
        draw();
    };

    const terminate = (proc: Target) => {
        try {
            process.kill(proc.pid, "SIGTERM");
            say(options.msgs.labels.killed(proc.name));
        } catch {
            say(options.msgs.labels.killFailed(proc.name));
        }
    };

    return new Promise<TuiResult>((resolve) => {
        let closed = false;
        let timers: NodeJS.Timeout[] = [];

        const restore = () => {
            if (closed) return;
            closed = true;
            timers.forEach(clearInterval);
            timers = [];
            clearTimeout(noticeTimer);
            input.close();
            screen.leave();
            if (stdin.isTTY) stdin.setRawMode(false);
            stdin.pause();
            stdout.removeListener("resize", onResize);
            process.removeListener("SIGINT", onSignal);
            process.removeListener("SIGTERM", onSignal);
            process.removeListener("SIGHUP", onSignal);
            process.removeListener("exit", restore);
            process.removeListener("uncaughtException", onCrash);
        };

        const quit = () => {
            restore();
            resolve({ mood: verdict.mood, theme });
        };
        const onSignal = () => quit();
        const onCrash = (error: unknown) => {
            restore();
            console.error(error);
            process.exit(1);
        };
        const onResize = () => {
            screen.invalidate();
            draw();
        };

        const onKey = (text: string | undefined, key: Key | undefined) => {
            const name = key?.name ?? text;
            if (key?.ctrl && name === "c") return quit();

            if (confirm) {
                const target = confirm;
                confirm = undefined;
                if (name === "y" || name === "o") terminate(target);
                draw();
                return;
            }
            if (help) {
                help = false;
                draw();
                return;
            }
            switch (name) {
                case "q":
                    return quit();
                case "right":
                    return switchTab(tab + 1);
                case "left":
                    return switchTab(tab - 1);
                case "tab":
                    return switchTab(key?.shift ? tab - 1 : tab + 1);
                case "p":
                    paused = !paused;
                    break;
                case "?":
                    help = true;
                    break;
                case "s":
                    if (tab === 5) {
                        sort = nextSort(sort);
                        refreshProcs();
                    }
                    break;
                case "l":
                    if (tab === 5 && frame?.list) focus = active() === "ports" ? "procs" : "ports";
                    break;
                case "k":
                    if (tab === 5) {
                        const listener = listeners[listSelected];
                        if (active() === "ports" && listener) {
                            confirm = {
                                pid: listener.pid,
                                name: listener.name,
                                ports: listener.ports,
                            };
                        } else if (procs[selected]) confirm = procs[selected];
                    }
                    break;
                case "down":
                    if (tab === 5) move(1);
                    break;
                case "up":
                    if (tab === 5) move(-1);
                    break;
                case "pagedown":
                    if (tab === 5) move(10);
                    break;
                case "pageup":
                    if (tab === 5) move(-10);
                    break;
                default:
                    if (text && /^[1-6]$/.test(text)) return switchTab(Number(text) - 1);
                    return;
            }
            draw();
        };

        const onMouse = (event: MouseEvent) => {
            if (help || confirm) return;
            if (tab === 5 && (event.kind === "wheel" || event.button === "left")) {
                const hit = listAt(event.y);
                if (event.kind === "wheel") {
                    if (hit) focus = hit.list;
                    move(event.direction * WHEEL_ROWS, hit?.list);
                    return draw();
                }
                if (hit?.index !== undefined) {
                    focus = hit.list;
                    select(hit.index, hit.list);
                    return draw();
                }
            }
            if (
                event.kind === "click" &&
                frame &&
                event.y >= frame.tabRow &&
                event.y <= frame.tabRow + 1
            ) {
                const hit = frame.tabs.findIndex(([from, to]) => event.x >= from && event.x < to);
                if (hit >= 0) switchTab(hit);
            }
        };

        if (stdin.isTTY) stdin.setRawMode(true);
        screen.enter();
        const input = createInput(stdin, onKey, onMouse);
        stdout.on("resize", onResize);
        process.on("SIGINT", onSignal);
        process.on("SIGTERM", onSignal);
        process.on("SIGHUP", onSignal);
        process.on("uncaughtException", onCrash);
        process.on("exit", restore);
        refreshProcs();
        draw();
        timers.push(setInterval(measure, options.interval));
        if (options.anim) timers.push(setInterval(animate, FRAME_MS));
    });
}
