import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { homedir, uptime } from "node:os";
import { basename, dirname, join, relative } from "node:path";

import type { Listener } from "./sample.ts";

// Clock ticks per second of /proc/[pid]/stat on Linux
const USER_HZ = 100;

// Size of a memory page, the unit of the resident size in /proc/[pid]/stat
const PAGE = 4096;

// Longest command shown; a longer one ends with an ellipsis
const NAME_MAX = 60;

// An owner that cannot be found is looked for again after this long, not at every reading
const MISS_TTL = 20_000;

// Depth at which the walk up the parents gives up
const MAX_DEPTH = 32;

/**
 * A listening TCP socket, from /proc/net/tcp or /proc/net/tcp6.
 */
export interface Socket {
    port: number;
    inode: number;
    uid: number;
}

/**
 * Raw facts about one process, from /proc/[pid]/stat. The name is the short name of the
 * process, the kernel's comm (15 characters at most). The tty is the controlling terminal, 0
 * for a process without one. The start is the time since boot in clock ticks and rss the
 * resident memory in bytes.
 */
export interface Stat {
    name: string;
    ppid: number;
    tty: number;
    start: number;
    rss: number;
}

/**
 * One process on the way up from a listener to the root of its tree. The cmd is its command
 * line, arguments joined by spaces.
 */
export interface Ancestor {
    pid: number;
    name: string;
    cmd: string;
    tty: number;
}

/**
 * What the environment or the cgroup of a process says about where it came from, for those
 * whose launcher is gone. The claude flag means the environment carries CLAUDECODE=1, so a
 * Claude Code session started it. The vscode flag means TERM_PROGRAM=vscode, so it was started
 * in a VS Code terminal. The service flag means it runs in a systemd user service, which keeps
 * it on purpose. The desktop flag means it runs in the scope of a desktop application, which
 * the user launched from the menu.
 */
export interface Hints {
    claude?: boolean;
    vscode?: boolean;
    service?: boolean;
    desktop?: boolean;
}

/**
 * Who started a process and whether anyone is still there.
 */
export interface Origin {
    tool?: string;
    alone: boolean;
}

/**
 * A program that launches others. A process under a live one is watched by somebody. The match
 * is tested against the command line of each ancestor. The live flag is false for a trace of
 * the tool that does not mean the tool itself is still around. The hide flag is true when its
 * own processes are the tool, not servers of the user, so they are left out of the list.
 */
interface Tool {
    name: string;
    match: RegExp;
    live: boolean;
    hide?: boolean;
}

/**
 * The reading of /proc, kept apart so tests can feed a fake one. Every method fails quietly:
 * processes come and go, and other users' files cannot be opened. The text and link methods
 * give undefined when the path is missing or unreadable, and names gives an empty list. The
 * exists method tells whether a path exists.
 */
export interface Source {
    text: (path: string) => string | undefined;
    names: (path: string) => string[];
    link: (path: string) => string | undefined;
    exists: (path: string) => boolean;
}

/**
 * Where the reader is run: the user it keeps the sockets of, and the clock. The uptime gives
 * seconds since the machine booted and now gives milliseconds, for the memory of owners that
 * were not found.
 */
export interface Context {
    uid: number;
    home: string;
    uptime: () => number;
    now: () => number;
}

/**
 * Reads the listening ports of the user's own processes. The read method returns the listeners
 * by lowest port and never throws.
 */
export interface PortReader {
    read: () => Listener[];
}

// Launchers that say somebody may still watch the process; the first match of an ancestor wins
export const TOOLS: Tool[] = [
    { name: "Claude Code", match: /\.claude\/shell-snapshots/, live: false },
    {
        name: "Claude Code",
        match: /^(?:\S*\/)?claude(?: |$)|@anthropic-ai\/claude-code/,
        live: true,
    },
    {
        name: "VS Code",
        match: /^(?:\S*\/)?(?:code|code-insiders|codium|code-oss)(?: |$)/,
        live: true,
        hide: true,
    },
    { name: "Cursor", match: /^(?:\S*\/)?cursor(?: |$)/, live: true, hide: true },
    { name: "Windsurf", match: /^(?:\S*\/)?windsurf(?: |$)/, live: true, hide: true },
    { name: "tmux", match: /^tmux(?:: | |$)/, live: true },
    { name: "screen", match: /^(?:\S*\/)?screen(?: |$)|^SCREEN(?: |$)/i, live: true },
    { name: "SSH", match: /^sshd: /, live: true },
];

// The desktop session: an app started from it was started by the person at the keyboard
const SESSIONS =
    /^(?:\S*\/)?(?:cinnamon-session(?:-binary)?|gnome-session(?:-binary)?|plasmashell|startplasma\S*|xfce4-session|mate-session|lxsession|sway|Hyprland)(?: |$)/;

// Processes that adopt the children of those that died: past them, nobody started anything
const SUBREAPER = /^(?:\S*\/)?(?:systemd|init|tini|dumb-init)(?: |$)/;

// Shells: one with a terminal is somebody's open terminal
const SHELLS = new Set(["bash", "zsh", "fish", "sh", "dash", "ksh", "tcsh", "csh", "nu"]);

// Workers started by a launcher that is the one worth naming
const WORKERS = [/^next-server\b/, /preflight\.cjs/];

// Commands whose first argument is a script
const INTERPRETERS = new Set([
    "node",
    "nodejs",
    "bun",
    "deno",
    "python",
    "python3",
    "ruby",
    "perl",
    "php",
    "bash",
    "sh",
]);

// Interpreter flags followed by a value, which is not the script
const VALUE_FLAGS = new Set([
    "-r",
    "--require",
    "--import",
    "--loader",
    "--experimental-loader",
    "--env-file",
    "--conditions",
    "-C",
]);

// Flags that only say where to listen: the port column already does
const PORT_FLAGS = new Set(["-p", "--port"]);

// Flags that add nothing, with or without a value
const NOISE_FLAGS = new Set(["-H", "--hostname", "--clear-screen=false"]);

// Commands better known by another name
const ALIASES: { match: RegExp; name: string }[] = [
    { match: /^\S*\/native-binary\/claude(?: |$)/, name: "claude" },
];

/**
 * Reads /proc/net/tcp or /proc/net/tcp6.
 *
 * @param text - Content of the file, one socket per line after a header
 * @returns The sockets in LISTEN state, with their port, inode and owner
 */
export function parseTcp(text: string): Socket[] {
    const sockets: Socket[] = [];
    for (const line of text.split("\n")) {
        // sl local_address rem_address st tx:rx tr:when retrnsmt uid timeout inode
        const fields = line.trim().split(/\s+/);
        if (fields[3] !== "0A") continue;
        const port = fromHex(fields[1]?.slice(fields[1].lastIndexOf(":") + 1));
        const uid = Number(fields[7]);
        const inode = Number(fields[9]);
        if (Number.isNaN(port) || Number.isNaN(uid) || !(inode > 0)) continue;
        sockets.push({ port, inode, uid });
    }
    return sockets;
}

/**
 * Reads a hexadecimal number.
 *
 * @param hex - Digits, or undefined
 * @returns The number, or NaN when there is none
 */
function fromHex(hex: string | undefined): number {
    return hex ? Number.parseInt(hex, 16) : Number.NaN;
}

/**
 * Reads /proc/[pid]/stat.
 *
 * @param stat - Content of the file; the name sits in parentheses and may hold spaces
 * @returns The facts that matter here, or undefined when the text is not a stat line
 */
export function parseStat(stat: string): Stat | undefined {
    const open = stat.indexOf("(");
    const close = stat.lastIndexOf(")");
    if (open < 0 || close < open) return undefined;
    const fields = stat.slice(close + 2).split(" ");

    // After the name: ppid is field 1, tty 4, starttime 19 and the resident pages 21
    const ppid = Number(fields[1]);
    const tty = Number(fields[4]);
    const start = Number(fields[19]);
    const pages = Number(fields[21]);
    if ([ppid, tty, start, pages].some(Number.isNaN)) return undefined;
    return { name: stat.slice(open + 1, close), ppid, tty, start, rss: pages * PAGE };
}

/**
 * Computes how long a process has been running.
 *
 * @param start - Start time since boot, in clock ticks
 * @param uptimeSeconds - Seconds since boot
 * @returns Whole seconds, never negative
 */
export function ageOf(start: number, uptimeSeconds: number): number {
    return Math.max(0, Math.floor(uptimeSeconds - start / USER_HZ));
}

/**
 * Splits a raw /proc/[pid]/cmdline.
 *
 * @param raw - Arguments separated by NUL
 * @returns The arguments, without the empty strings that consecutive or trailing NULs leave
 */
export function parseCmdline(raw: string): string[] {
    return raw.split("\0").filter((arg) => arg !== "");
}

/**
 * Describes a command in a few words, naming the launcher of a server rather than its worker:
 * "tsx watch src/index.ts" rather than the node it spawns, "next dev" without its port and
 * host, "serve.mjs" without the interpreter.
 *
 * @param argv - Arguments of the process
 * @param ports - Ports it listens on, so the flags that repeat them can go
 * @param parent - Arguments of its parent, used when the process is a worker
 * @returns At most 60 characters
 */
export function commandName(argv: string[], ports: number[] = [], parent?: string[]): string {
    // A process that rewrote its title (chrome, next-server) holds its command in one argument
    const words = (list: string[]): string[] => (list.length === 1 ? list[0]!.split(" ") : list);
    let args = words(argv);
    if (parent && WORKERS.some((worker) => worker.test(argv.join(" ")))) args = words(parent);

    const cmd = args.join(" ");
    const first = args[0] ?? "";
    for (const alias of ALIASES) if (alias.match.test(cmd)) return alias.name;
    if (/\/(?:chrome|chromium)[^/ ]*$/.test(first)) {
        return cmd.includes("--headless") ? "chrome (headless)" : "chrome";
    }

    // The path of a binary or of a node_modules/.bin link is noise
    const tokens = args.map((arg) =>
        arg.includes("node_modules/.bin/") ? arg.slice(arg.lastIndexOf("/") + 1) : arg,
    );
    let program = basename(tokens[0] ?? "");
    const interpreted = INTERPRETERS.has(program);
    tokens.shift();
    if (program === "node" || program === "nodejs") {
        // Only the script is worth showing: drop the flags of node itself
        while (tokens[0]?.startsWith("-")) {
            const flag = tokens.shift() ?? "";
            if (VALUE_FLAGS.has(flag)) tokens.shift();
        }
        program = "";
    }
    if (interpreted && tokens[0]?.startsWith("/")) tokens[0] = basename(tokens[0]);

    const kept: string[] = program ? [program] : [];
    const seen = new Set<string>();
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i] ?? "";
        const next = tokens[i + 1];
        if (NOISE_FLAGS.has(token)) {
            if (!token.includes("=")) i++;
            continue;
        }
        if (token.startsWith("--hostname=")) continue;

        // "-p 2146" and "--port=2146" repeat what the port column says
        const inline = /^--port=(\d+)$/.exec(token);
        if (inline && ports.includes(Number(inline[1]))) continue;
        if (PORT_FLAGS.has(token) && next !== undefined && ports.includes(Number(next))) {
            i++;
            continue;
        }

        if (token.startsWith("-") && next !== undefined && !next.startsWith("-")) {
            const pair = `${token} ${next}`;
            if (seen.has(pair)) {
                i++;
                continue;
            }
            seen.add(pair);
        }
        kept.push(token);
    }

    const name = kept.join(" ");
    return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name;
}

/**
 * Shortens the folder a process runs in: the git project and the path inside it
 * ("shop/frontend"), else the path from the home folder ("~/notes"), else the path itself.
 *
 * @param cwd - Working directory of the process
 * @param home - Home folder of the user
 * @param isRepo - Tells whether a folder holds a .git entry
 * @returns A short label, never empty; the whole path when it is outside the home folder
 */
export function projectName(cwd: string, home: string, isRepo: (dir: string) => boolean): string {
    const path = cwd.replace(/ \(deleted\)$/, "") || "/";

    // The home folder and the root are never projects; a path that is not absolute is not walked
    for (let dir = path; dir.startsWith("/") && dir !== home && dir !== "/"; dir = dirname(dir)) {
        if (!isRepo(dir)) continue;
        const sub = relative(dir, path);
        return sub ? `${basename(dir)}/${sub}` : basename(dir);
    }
    if (path === home) return "~";
    if (path.startsWith(`${home}/`)) return `~/${path.slice(home.length + 1)}`;
    return path;
}

// A command line that asks for no window
const HEADLESS = /(^|\s)--headless\b/;

/**
 * Finds who started a process and whether that launcher is still there, by walking up its
 * parents until the one that adopts orphans. A known tool gives the name; a live tool, an
 * open terminal (a shell with a tty) or the desktop session says someone is watching.
 *
 * @param chain - The process first, then its parents, as far as they could be read
 * @param hints - What the environment says, used only when no tool is found above it
 * @returns The tool when recognised, and whether the process is left alone
 */
export function classifyOrigin(chain: Ancestor[], hints: Hints = {}): Origin {
    let tool: string | undefined;
    let watched = false;
    for (const ancestor of chain) {
        if (ancestor.pid <= 1 || SUBREAPER.test(ancestor.cmd)) break;
        const known = TOOLS.find((candidate) => candidate.match.test(ancestor.cmd));
        if (known) {
            tool ??= known.name;
            if (known.live) watched = true;
        }
        if (SESSIONS.test(ancestor.cmd)) watched = true;
        if (SHELLS.has(ancestor.name) && ancestor.tty > 0) watched = true;
    }
    if (watched) return { tool, alone: false };

    // Nobody above: what the process carries tells where it came from, a user service stays
    if (!tool && hints.claude) tool = "Claude Code";
    else if (!tool && hints.vscode) tool = "VS Code";
    if (!tool && hints.service) return { tool: "systemd", alone: false };

    // An app started from the menu hangs from systemd --user: its scope proves a person opened it
    if (!tool && hints.desktop && !HEADLESS.test(chain[0]?.cmd ?? "")) {
        return { tool, alone: false };
    }
    return { tool, alone: true };
}

/**
 * Tells whether a command is a tool's own process rather than a server of the user.
 *
 * @param cmd - Joined command line, matched against the hide patterns of TOOLS
 * @returns True for the helpers of an editor, which listen on ports of their own
 */
export function isHidden(cmd: string): boolean {
    return TOOLS.some((tool) => tool.hide && tool.match.test(cmd));
}

/**
 * Reads what the environment and the cgroup of a process say about its origin.
 *
 * @param environ - Content of /proc/[pid]/environ
 * @param cgroup - Content of /proc/[pid]/cgroup
 * @returns The four flags, each false when the text does not prove it
 */
export function parseHints(environ: string, cgroup: string): Hints {
    const last = cgroup.trim().split("\n").pop() ?? "";
    const unit = last.slice(last.lastIndexOf("/") + 1);
    return {
        claude: /(?:^|\0)CLAUDECODE=1(?:\0|$)/.test(environ),
        vscode: /(?:^|\0)TERM_PROGRAM=vscode(?:\0|$)/.test(environ),
        service: unit.endsWith(".service") && !unit.startsWith("user@"),
        desktop: unit.startsWith("app-") && unit.endsWith(".scope"),
    };
}

// The reading of the real /proc
export const procSource: Source = {
    text(path) {
        try {
            return readFileSync(path, "utf8");
        } catch {
            return undefined;
        }
    },
    names(path) {
        try {
            return readdirSync(path);
        } catch {
            return [];
        }
    },
    link(path) {
        try {
            return readlinkSync(path);
        } catch {
            return undefined;
        }
    },
    exists: existsSync,
};

/**
 * What stays true of a process as long as it lives, so it is read once.
 */
interface Fixed {
    start: number;
    argv: string[];
    project: string;
    hints?: Hints;
}

/**
 * Creates a reader of the listening ports of the user's processes. It keeps what it learns
 * between readings: which process owns which socket, and the command, folder and environment
 * of each process, so a repeated reading only checks that nothing moved.
 *
 * Cost, for the sampler to weigh: a warm reading is one read of /proc/net/tcp and /tcp6, a
 * readlink per listening socket to confirm its owner, and per listener its stat, its
 * ancestors' stats and the `children` file of each of its threads. A new socket makes one scan
 * of every /proc/[pid]/fd (a readlink per descriptor of every process, stopped as soon as all
 * owners are found), which is the expensive part.
 *
 * @param source - The /proc to read, the real one by default
 * @param context - The user and the clock, taken from this process by default
 * @returns A reader whose read never throws and which keeps its caches between calls
 */
export function createPortReader(
    source: Source = procSource,
    context: Context = {
        uid: process.getuid?.() ?? -1,
        home: homedir(),
        uptime,
        now: Date.now,
    },
): PortReader {
    const owners = new Map<number, { pid: number; fd: string }>();
    const missed = new Map<number, number>();
    const fixed = new Map<number, Fixed>();
    const commands = new Map<string, string>();
    const touched = new Set<string>();
    let hasChildren = true;

    const isRepo = (dir: string): boolean => source.exists(join(dir, ".git"));

    const statOf = (pid: number): Stat | undefined => {
        const text = source.text(`/proc/${pid}/stat`);
        return text ? parseStat(text) : undefined;
    };

    // The command line is remembered while the pid keeps its start time
    const cmdOf = (pid: number, start: number): string[] => {
        const key = `${pid}:${start}`;
        touched.add(key);
        let raw = commands.get(key);
        if (raw === undefined) {
            raw = source.text(`/proc/${pid}/cmdline`) ?? "";
            commands.set(key, raw);
        }
        return parseCmdline(raw);
    };

    // A forking server (gunicorn, nginx) shares its socket: show the master, not the first worker
    const topHolder = (pid: number, fd: string, inode: number): { pid: number; fd: string } => {
        let top = { pid, fd };
        const seen = new Set([pid]);
        while (seen.size < MAX_DEPTH) {
            const parent = statOf(top.pid)?.ppid;
            const stat = parent && parent > 1 && !seen.has(parent) ? statOf(parent) : undefined;
            if (!parent || !stat || SUBREAPER.test(cmdOf(parent, stat.start).join(" "))) break;
            const held = source
                .names(`/proc/${parent}/fd`)
                .find((name) => source.link(`/proc/${parent}/fd/${name}`) === `socket:[${inode}]`);
            if (held === undefined) break;
            seen.add(parent);
            top = { pid: parent, fd: held };
        }
        return top;
    };

    // The descriptors are scanned only for sockets whose owner is not known yet
    const findOwners = (inodes: Set<number>): Map<number, number> => {
        const found = new Map<number, number>();
        const lost: number[] = [];
        const now = context.now();
        for (const inode of inodes) {
            const owner = owners.get(inode);
            if (owner && source.link(`/proc/${owner.pid}/fd/${owner.fd}`) === `socket:[${inode}]`) {
                found.set(inode, owner.pid);
            } else if (now - (missed.get(inode) ?? -Infinity) >= MISS_TTL) {
                owners.delete(inode);
                lost.push(inode);
            }
        }

        if (lost.length > 0) {
            // Newest first: a server just started has a high pid, so the scan ends early
            const wanted = new Set(lost);
            const pids = source
                .names("/proc")
                .filter((name) => /^\d+$/.test(name))
                .map(Number)
                .sort((a, b) => b - a);
            for (const pid of pids) {
                if (wanted.size === 0) break;
                for (const fd of source.names(`/proc/${pid}/fd`)) {
                    const target = source.link(`/proc/${pid}/fd/${fd}`);
                    if (!target?.startsWith("socket:[")) continue;
                    const inode = Number(target.slice(8, -1));
                    if (!wanted.delete(inode)) continue;
                    const top = topHolder(pid, fd, inode);
                    owners.set(inode, top);
                    found.set(inode, top.pid);
                    if (wanted.size === 0) break;
                }
            }
            for (const inode of wanted) missed.set(inode, now);
        }
        for (const inode of owners.keys()) if (!inodes.has(inode)) owners.delete(inode);
        for (const inode of missed.keys()) if (!inodes.has(inode)) missed.delete(inode);
        return found;
    };

    // The direct children come from the `children` file of each thread of the process
    const childrenOf = (pid: number, everyone: () => Map<number, number[]>): number[] => {
        if (hasChildren) {
            const tids = source.names(`/proc/${pid}/task`);
            const result: number[] = [];
            for (const tid of tids) {
                const text = source.text(`/proc/${pid}/task/${tid}/children`);
                if (text === undefined) {
                    // No CONFIG_PROC_CHILDREN: scan every process; a vanished one proves nothing
                    if (tid === tids[0] && source.exists(`/proc/${pid}/task/${tid}/stat`)) {
                        hasChildren = false;
                    }
                    continue;
                }
                for (const child of text.split(/\s+/)) if (child) result.push(Number(child));
            }
            if (hasChildren) return result;
        }
        return everyone().get(pid) ?? [];
    };

    // The chain starts with the process itself, then its parents
    const ancestry = (pid: number, stat: Stat): { chain: Ancestor[]; parent?: string[] } => {
        const chain: Ancestor[] = [];
        let parent: string[] | undefined;
        const seen = new Set<number>();
        let current: number | undefined = pid;
        let info: Stat | undefined = stat;
        while (current && current > 0 && info && chain.length < MAX_DEPTH && !seen.has(current)) {
            seen.add(current);
            const argv = cmdOf(current, info.start);
            if (chain.length === 1) parent = argv;
            chain.push({ pid: current, name: info.name, cmd: argv.join(" "), tty: info.tty });
            current = info.ppid;
            info = current > 0 ? statOf(current) : undefined;
        }
        return { chain, parent };
    };

    // For a process whose command line says nothing (a title rewritten to blanks)
    const nameFallback = (pid: number, stat: Stat): string => {
        const comm = stat.name.trim();
        if (comm) return comm;
        const exe = source.link(`/proc/${pid}/exe`)?.replace(/ \(deleted\)$/, "");
        return (exe && basename(exe).trim()) || String(pid);
    };

    const build = (
        pid: number,
        ports: number[],
        everyone: () => Map<number, number[]>,
        uptimeSeconds: number,
    ): { listener: Listener; kids: Map<number, number> } | undefined => {
        const stat = statOf(pid);
        if (!stat) return undefined;

        let own = fixed.get(pid);
        if (own?.start !== stat.start) {
            const cwd = source.link(`/proc/${pid}/cwd`);
            own = {
                start: stat.start,
                argv: cmdOf(pid, stat.start),
                project: cwd === undefined ? "?" : projectName(cwd, context.home, isRepo),
            };
            fixed.set(pid, own);
        }
        if (isHidden(own.argv.join(" "))) return undefined;

        const { chain, parent } = ancestry(pid, stat);
        let origin = classifyOrigin(chain);
        if (origin.alone) {
            // The launcher is gone: the environment of the process may still say who it was
            own.hints ??= parseHints(
                source.text(`/proc/${pid}/environ`) ?? "",
                source.text(`/proc/${pid}/cgroup`) ?? "",
            );
            origin = classifyOrigin(chain, own.hints);
        }

        let mem = stat.rss;
        const kids = new Map<number, number>();
        for (const child of childrenOf(pid, everyone)) {
            const rss = statOf(child)?.rss ?? 0;
            kids.set(child, rss);
            mem += rss;
        }

        const listener: Listener = {
            pid,
            ports,
            name: commandName(own.argv, ports, parent).trim() || nameFallback(pid, stat),
            mem,
            since: ageOf(stat.start, uptimeSeconds),
            project: own.project,
            tool: origin.tool,
            alone: origin.alone,
        };
        return { listener, kids };
    };

    return {
        read() {
            try {
                const sockets = [
                    ...parseTcp(source.text("/proc/net/tcp") ?? ""),
                    ...parseTcp(source.text("/proc/net/tcp6") ?? ""),
                ].filter((socket) => socket.uid === context.uid);

                // A socket seen on IPv4 and IPv6 is one port
                const portsOf = new Map<number, Set<number>>();
                const found = findOwners(new Set(sockets.map((socket) => socket.inode)));
                for (const socket of sockets) {
                    const pid = found.get(socket.inode);
                    if (pid === undefined) continue;
                    portsOf.set(pid, (portsOf.get(pid) ?? new Set()).add(socket.port));
                }

                // The parent of every process, only built when a kernel lacks `children`
                let everyone: Map<number, number[]> | undefined;
                const children = (): Map<number, number[]> => {
                    if (everyone) return everyone;
                    everyone = new Map();
                    for (const name of source.names("/proc")) {
                        if (!/^\d+$/.test(name)) continue;
                        const stat = statOf(Number(name));
                        if (!stat) continue;
                        everyone.set(stat.ppid, [...(everyone.get(stat.ppid) ?? []), Number(name)]);
                    }
                    return everyone;
                };

                const uptimeSeconds = context.uptime();
                const built: { listener: Listener; kids: Map<number, number> }[] = [];
                for (const [pid, ports] of portsOf) {
                    try {
                        const result = build(
                            pid,
                            [...ports].sort((a, b) => a - b),
                            children,
                            uptimeSeconds,
                        );
                        if (result) built.push(result);
                    } catch {
                        // The process vanished halfway through its reading
                    }
                }

                // A listening child counts in both rows: tell how much, so a total counts it once
                const pids = new Set(built.map(({ listener }) => listener.pid));
                const listeners = built.map(({ listener, kids }) => {
                    let shared = 0;
                    for (const [child, rss] of kids) if (pids.has(child)) shared += rss;
                    return shared > 0 ? { ...listener, shared } : listener;
                });

                for (const pid of fixed.keys()) if (!portsOf.has(pid)) fixed.delete(pid);
                for (const key of commands.keys()) if (!touched.has(key)) commands.delete(key);
                touched.clear();
                return listeners.sort((a, b) => (a.ports[0] ?? 0) - (b.ports[0] ?? 0));
            } catch {
                return [];
            }
        },
    };
}
