import { History } from "../../core/history.ts";
import type { Listener, Snapshot } from "../../core/sample.ts";
import { judge, type Mood } from "../../core/state.ts";
import { messages } from "../../i18n/messages.ts";
import type { Lang } from "../../lib/format.ts";
import { colorsOf } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { createTheme } from "../theme.ts";
import { createPulse } from "../widgets.ts";

/**
 * Builds a believable snapshot for a mood.
 *
 * @param mood - How hot the machine should look
 * @returns A snapshot with 8 cores, a disk, a network and a battery
 */
export function machine(mood: Mood): Snapshot {
    const load = mood === "calm" ? 0.12 : mood === "hot" ? 0.8 : 0.99;
    const temp = mood === "calm" ? 45 : mood === "hot" ? 78 : 93;
    return {
        at: Date.UTC(2026, 0, 1, 12, 0, 0),
        host: "selene",
        kernel: "Linux 6.8.0",
        model: "Test CPU @ 3.00GHz",
        uptime: 40_000,
        cores: Array.from({ length: 8 }, () => load),
        cpu: load,
        ghz: 3.1,
        load: [load * 8, load * 7, load * 6],
        temp,
        gpu: 0.3,
        memory: { total: 16e9, used: 9e9, cache: 4e9, free: 3e9, swapTotal: 2e9, swapUsed: 1e8 },
        down: 120_000,
        up: 30_000,
        ifaces: [{ name: "eth0", address: "10.0.0.2", rx: 5e9, tx: 1e9 }],
        mounts: [{ device: "sda1", path: "/", used: 1e11, total: 4e11 }],
        read: 2e6,
        write: 1e6,
        procs: [
            { pid: 10, name: "chrome", cpu: 1.2, mem: 4e8 },
            { pid: 11, name: "node", cpu: 0.4, mem: 2e8 },
        ],
        listeners: [],
        battery: { level: 0.8, charging: true },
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
 * Builds the context of one frame, without colors so lines can be measured.
 *
 * @param mood - Mood of the machine
 * @param options - Language and environment of the theme
 * @returns A context ready for renderFrame
 */
export function context(mood: Mood, options: { lang?: Lang; env?: NodeJS.ProcessEnv } = {}): Ctx {
    const theme = createTheme(process.stdout, { env: options.env ?? { NO_COLOR: "1" } });
    const snap = machine(mood);
    const curves = {
        cpu: new History(),
        ram: new History(),
        down: new History(),
        up: new History(),
        read: new History(),
        write: new History(),
        cores: Array.from({ length: 8 }, () => new History()),
    };
    for (let i = 0; i < 30; i++) {
        curves.cpu.push(Math.abs(Math.sin(i / 3)));
        curves.ram.push(0.5);
        curves.down.push(i * 1000);
        curves.up.push(i * 300);
        curves.read.push(i * 5000);
        curves.write.push(i * 2000);
        curves.cores.forEach((core, k) => core.push(Math.abs(Math.sin((i + k) / 4))));
    }
    return {
        theme,
        colors: colorsOf(theme),
        msgs: messages(options.lang ?? "en"),
        lang: options.lang ?? "en",
        snap,
        curves,
        verdict: judge(snap),
        frame: 2,
        anim: true,
        pulse: createPulse(),
        procs: snap.procs,
        selected: 0,
        sort: "cpu",
    };
}

/**
 * Builds a context of the Processes tab with many processes and listening ports.
 *
 * @param options - Language, environment of the theme, and how many listeners
 * @returns A context whose snapshot holds listeners, some of them left alone
 */
export function portsContext(
    options: { lang?: Lang; env?: NodeJS.ProcessEnv; listeners?: number } = {},
): Ctx {
    const ctx = context("calm", options);
    const names = ["next dev", "tsx watch src/index.ts", "chrome", "claude-code", "vite", "python"];
    const projects = ["blog", "shop/frontend", "shop/backend", "tools/parser", "~"];
    const tools = [undefined, "Claude Code", "VS Code terminal", undefined];
    const procs = Array.from({ length: 20 }, (_, i) => ({
        pid: 1000 + i * 37,
        name: i % 4 === 0 ? "n\u00e9on" : `proc${i}`,
        cpu: (20 - i) / 8,
        mem: (30 + i * 11) * 1e6,
    }));
    const count = options.listeners ?? 12;
    const listeners: Listener[] = Array.from({ length: count }, (_, i) => ({
        // Every other process of the table listens, the rest are processes of their own
        pid: i < 6 ? procs[i * 2]!.pid : 90_000 + i,
        ports: i % 5 === 2 ? [3000 + i, 3001 + i, 3002 + i] : [3000 + i * 7],
        name: names[i % names.length]!,
        mem: (60 + i * 53) * 1e6,
        since: [42, 960, 18_180, 190_000][i % 4]!,
        project: projects[i % projects.length]!,
        tool: tools[i % tools.length],
        alone: i % 3 === 0,
    }));
    ctx.snap = { ...ctx.snap, procs, listeners };
    ctx.procs = procs;
    ctx.listeners = listeners;
    ctx.focus = "procs";
    ctx.listSelected = 1;
    return ctx;
}
