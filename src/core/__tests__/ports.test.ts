import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    ageOf,
    type Ancestor,
    classifyOrigin,
    commandName,
    createPortReader,
    isHidden,
    parseCmdline,
    parseHints,
    parseStat,
    parseTcp,
    projectName,
    type Source,
} from "../ports.ts";

const TCP = [
    "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
    "   0: 0100007F:AE63 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 34623 1 0000000000000000 100 0 0 10 0",
    "   1: 0100007F:0277 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 10182 1 0000000000000000 100 0 0 10 0",
    "  18: 2502A8C0:E5AE 7B236822:0050 01 00000000:00000000 02:00000FAA 00000000  1000        0 3538553 2 0000000000000000 21 4 20 10 -1",
    "",
].join("\n");

const TCP6 = [
    "  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
    "   0: 00000000000000000000000000000000:01BB 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 219815 1 0000000000000000 100 0 0 10 0",
    "   1: 00000000000000000000000001000000:AE63 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 34700 1 0000000000000000 100 0 0 10 0",
    "",
].join("\n");

const STAT =
    "5052 (claude) S 4148 4026 4026 0 -1 4194304 2903659 151656692 4388 29626 80250 9822 437323 201854 20 0 14 0 10442 5905571840 77958 18446744073709551615 34721024 166240080 140721316165312 0 0 0 0 4096 1937796351 0 0 0 17 2 0 0 0 0 0 166300656 404377600 531038208 140721316169376 140721316169819 140721316169819 140721316175760 0";

describe("parseTcp", () => {
    it("keeps the sockets that listen, with port, inode and owner", () => {
        assert.deepEqual(parseTcp(TCP), [
            { port: 0xae63, inode: 34623, uid: 1000 },
            { port: 0x0277, inode: 10182, uid: 0 },
        ]);
    });

    it("reads IPv6 addresses the same way", () => {
        assert.deepEqual(parseTcp(TCP6), [
            { port: 443, inode: 219815, uid: 0 },
            { port: 0xae63, inode: 34700, uid: 1000 },
        ]);
    });

    it("ignores empty and broken text", () => {
        assert.deepEqual(parseTcp(""), []);
        assert.deepEqual(parseTcp("garbage\n 0: x:y 0A"), []);
    });
});

describe("parseStat", () => {
    it("reads parent, terminal, start and resident memory", () => {
        assert.deepEqual(parseStat(STAT), {
            name: "claude",
            ppid: 4148,
            tty: 0,
            start: 10442,
            rss: 77958 * 4096,
        });
    });

    it("keeps names with spaces and parentheses", () => {
        const stat = STAT.replace("(claude)", "(Web (Content) x)");
        assert.equal(parseStat(stat)?.name, "Web (Content) x");
        assert.equal(parseStat(stat)?.ppid, 4148);
    });

    it("gives up on text that is not a stat line", () => {
        assert.equal(parseStat("nothing here"), undefined);
        assert.equal(parseStat("1 (x) S"), undefined);
    });
});

describe("ageOf", () => {
    it("counts seconds since the start", () => {
        assert.equal(ageOf(10442, 19470.77), 19366);
        assert.equal(ageOf(100, 1), 0);
        assert.equal(ageOf(99999, 5), 0);
    });
});

describe("parseCmdline", () => {
    it("splits on NUL and drops the empty tail", () => {
        assert.deepEqual(parseCmdline("node\0serve.mjs\0"), ["node", "serve.mjs"]);
        assert.deepEqual(parseCmdline(""), []);
    });
});

describe("commandName", () => {
    it("drops the port, the host and the duplicates of next dev", () => {
        const argv = [
            "node",
            "/home/me/app/node_modules/.bin/next",
            "dev",
            "-p",
            "2146",
            "-p",
            "2146",
            "-H",
            "127.0.0.1",
        ];
        assert.equal(commandName(argv, [2146]), "next dev");
    });

    it("keeps a port the server does not listen on, once", () => {
        const argv = ["next", "dev", "-p", "3000", "-p", "3000"];
        assert.equal(commandName(argv, [3001]), "next dev -p 3000");
    });

    it("names the launcher of a worker through its parent", () => {
        const worker = ["next-server (v15.1.0)"];
        const parent = ["node", "/home/me/app/node_modules/.bin/next", "dev", "-p", "2146"];
        assert.equal(commandName(worker, [2146], parent), "next dev");

        const tsxWorker = [
            "/usr/bin/node",
            "--require",
            "/home/me/app/node_modules/tsx/dist/preflight.cjs",
            "--import",
            "file:///home/me/app/node_modules/tsx/dist/loader.mjs",
            "src/index.ts",
        ];
        const tsx = ["node", "/home/me/app/node_modules/.bin/tsx", "watch", "src/index.ts"];
        assert.equal(commandName(tsxWorker, [8080], tsx), "tsx watch src/index.ts");
    });

    it("keeps a worker as it is when its parent cannot be read", () => {
        assert.equal(commandName(["next-server (v15.1.0)"], []), "next-server (v15.1.0)");
    });

    it("shows scripts without the interpreter", () => {
        assert.equal(commandName(["node", "serve.mjs"]), "serve.mjs");
        assert.equal(commandName(["/usr/bin/node", "/home/me/site/serve.mjs"]), "serve.mjs");
        assert.equal(commandName(["node", "--enable-source-maps", "dist/cli.js"]), "dist/cli.js");
        assert.equal(commandName(["node", "--require", "./hook.js", "app.js"]), "app.js");
        assert.equal(commandName(["tsx", "src/index.ts"]), "tsx src/index.ts");
        assert.equal(
            commandName(["/home/me/app/node_modules/.bin/tsx", "src/index.ts"]),
            "tsx src/index.ts",
        );
    });

    it("keeps other interpreters and shortens their script", () => {
        assert.equal(
            commandName(["/usr/bin/python3", "/srv/api/app.py", "--port", "8000"], [8000]),
            "python3 app.py",
        );
    });

    it("names chrome, with or without a window", () => {
        const one = (flags: string) => [`/opt/google/chrome/chrome ${flags} about:blank`];
        assert.equal(
            commandName(one("--headless=new --remote-debugging-port=9885"), [9885]),
            "chrome (headless)",
        );
        assert.equal(commandName(one("--remote-debugging-port=9222"), [9222]), "chrome");
        assert.equal(
            commandName(["/usr/bin/chromium", "--headless", "--remote-debugging-port=1"]),
            "chrome (headless)",
        );
    });

    it("gives the Claude Code binary a short name", () => {
        const argv = [
            "/home/me/.vscode/extensions/anthropic.claude-code-2.1.3-linux-x64/resources/native-binary/claude",
            "--output-format",
            "stream-json",
        ];
        assert.equal(commandName(argv), "claude");
    });

    it("cuts long commands at 60 characters", () => {
        const name = commandName(["tool", "x".repeat(200)]);
        assert.equal(name.length, 60);
        assert.ok(name.endsWith("…"));
    });
});

describe("projectName", () => {
    const home = "/home/me";
    const repos = new Set(["/home/me/work/shop", "/srv/shop", "/home/me"]);
    const isRepo = (dir: string) => repos.has(dir);

    it("names the git project and the path inside it", () => {
        assert.equal(projectName("/home/me/work/shop", home, isRepo), "shop");
        assert.equal(projectName("/home/me/work/shop/frontend", home, isRepo), "shop/frontend");
        assert.equal(projectName("/srv/shop/api/v2", home, isRepo), "shop/api/v2");
    });

    it("falls back to the path from home, then to the absolute path", () => {
        assert.equal(projectName("/home/me/notes/ideas", home, isRepo), "~/notes/ideas");
        assert.equal(projectName("/home/me", home, isRepo), "~");
        assert.equal(projectName("/tmp/build", home, isRepo), "/tmp/build");
        assert.equal(projectName("/", home, isRepo), "/");
    });

    it("ignores the note a deleted folder carries", () => {
        assert.equal(projectName("/home/me/notes (deleted)", home, isRepo), "~/notes");
    });
});

/**
 * Builds a process ancestry from a list of described processes, child first.
 *
 * @param items - Tuples of command line, name (read from the command when absent), tty (0 when absent)
 * @returns The ancestors with decreasing pids, as classifyOrigin walks them
 */
function chain(...items: [string, string?, number?][]): Ancestor[] {
    return items.map(([cmd, name, tty], i) => ({
        pid: 1000 - i,
        name: name ?? cmd.split(" ")[0]?.split("/").pop() ?? "",
        cmd,
        tty: tty ?? 0,
    }));
}

const SYSTEMD = ["/usr/lib/systemd/systemd --user", "systemd"] as [string, string];
const NEXT: [string, string] = ["node /app/node_modules/.bin/next dev -p 2146", "next"];
const WORKER: [string, string] = ["next-server (v15.1.0)", "next-server"];

describe("projectName on odd paths", () => {
    it("returns at once for a path that is not absolute, instead of walking up forever", () => {
        assert.equal(
            projectName("a/b", "/home/x", () => false),
            "a/b",
        );
        assert.equal(
            projectName(".", "/home/x", () => true),
            ".",
        );
        assert.equal(
            projectName("", "/home/x", () => true),
            "/",
        );
    });
});

describe("classifyOrigin", () => {
    it("leaves alone a server whose launcher is gone, and names the Claude session by hint", () => {
        const origin = classifyOrigin(chain(WORKER, NEXT, SYSTEMD), { claude: true });
        assert.deepEqual(origin, { tool: "Claude Code", alone: true });
    });

    it("names the tool by hint only when nothing above says it", () => {
        const origin = classifyOrigin(chain(WORKER, NEXT, SYSTEMD), { claude: true, vscode: true });
        assert.equal(origin.tool, "Claude Code");
        assert.deepEqual(classifyOrigin(chain(WORKER, NEXT, SYSTEMD), { vscode: true }), {
            tool: "VS Code",
            alone: true,
        });
    });

    it("does not leave alone a server in a live VS Code terminal", () => {
        const origin = classifyOrigin(
            chain(
                WORKER,
                NEXT,
                ["/bin/bash", "bash", 34816],
                ["/usr/share/code/code --type=ptyHost --lang=en-US"],
                ["/usr/share/code/code ."],
                SYSTEMD,
            ),
        );
        assert.deepEqual(origin, { tool: "VS Code", alone: false });
    });

    it("leaves alone what a Claude shell started once the session ended", () => {
        const origin = classifyOrigin(
            chain(
                WORKER,
                [
                    "/bin/bash -c source /home/me/.claude/shell-snapshots/snapshot-bash-1.sh && eval x",
                    "bash",
                ],
                SYSTEMD,
            ),
        );
        assert.deepEqual(origin, { tool: "Claude Code", alone: true });
    });

    it("does not leave alone what a live Claude session started", () => {
        const origin = classifyOrigin(
            chain(
                ["/usr/bin/chrome --headless"],
                ["/bin/bash -c source /home/me/.claude/shell-snapshots/snapshot-bash-1.sh", "bash"],
                ["/home/me/.vscode/extensions/x/resources/native-binary/claude --verbose"],
                ["/usr/share/code/code --type=utility"],
                SYSTEMD,
            ),
        );
        assert.deepEqual(origin, { tool: "Claude Code", alone: false });
    });

    it("leaves alone headless chrome left behind by tests", () => {
        const origin = classifyOrigin(
            chain(["/opt/google/chrome/chrome --headless=new"], SYSTEMD),
            {
                claude: false,
                vscode: false,
                service: false,
            },
        );
        assert.deepEqual(origin, { tool: undefined, alone: true });
    });

    it("counts a plain terminal as somebody, but a shell without terminal as nobody", () => {
        assert.deepEqual(classifyOrigin(chain(WORKER, NEXT, ["-bash", "bash", 34817], SYSTEMD)), {
            tool: undefined,
            alone: false,
        });
        assert.equal(
            classifyOrigin(chain(WORKER, NEXT, ["/bin/bash", "bash", 0], SYSTEMD)).alone,
            true,
        );
    });

    it("recognises tmux and the desktop session", () => {
        assert.deepEqual(
            classifyOrigin(chain(NEXT, ["bash", "bash", 34818], ["tmux: server", "tmux"], SYSTEMD)),
            { tool: "tmux", alone: false },
        );
        assert.equal(
            classifyOrigin(
                chain(
                    ["/opt/app/app"],
                    ["/usr/bin/cinnamon-session-binary --session cinnamon"],
                    SYSTEMD,
                ),
            ).alone,
            false,
        );
    });

    it("trusts a systemd user service to run on purpose", () => {
        const origin = classifyOrigin(chain(["python3 /opt/daemon.py", "python3"], SYSTEMD), {
            service: true,
        });
        assert.deepEqual(origin, { tool: "systemd", alone: false });
    });

    it("is alone when the whole chain is gone", () => {
        assert.deepEqual(classifyOrigin(chain(NEXT)), { tool: undefined, alone: true });
        assert.deepEqual(classifyOrigin([]), { tool: undefined, alone: true });
    });

    it("stops at init, even when a tool sits above it", () => {
        const origin = classifyOrigin(
            chain(NEXT, ["/sbin/init splash", "init"], ["/usr/share/code/code ."]),
        );
        assert.equal(origin.alone, true);
    });
});

describe("applications started from the desktop menu", () => {
    const chain: Ancestor[] = [
        { pid: 4148, name: "someapp", cmd: "/opt/someapp/someapp --type=utility", tty: 0 },
        { pid: 4026, name: "someapp", cmd: "/opt/someapp/someapp", tty: 0 },
        { pid: 1644, name: "systemd", cmd: "/usr/lib/systemd/systemd --user", tty: 0 },
    ];
    const cgroup =
        "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-com.example.Some-4026.scope\n";

    it("does not leave alone an app whose scope says it was opened from the menu", () => {
        const hints = parseHints("", cgroup);
        assert.equal(hints.desktop, true);
        assert.deepEqual(classifyOrigin(chain, hints), { tool: undefined, alone: false });
    });

    it("leaves alone a browser without a window, although it has a scope of its own", () => {
        const headless: Ancestor[] = [
            {
                pid: 911974,
                name: "chrome",
                cmd: "/opt/google/chrome/chrome --headless=new",
                tty: 0,
            },
            { pid: 1644, name: "systemd", cmd: "/usr/lib/systemd/systemd --user", tty: 0 },
        ];
        const scope =
            "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-com.google.Chrome-911974.scope\n";
        assert.deepEqual(classifyOrigin(headless, parseHints("", scope)), {
            tool: undefined,
            alone: true,
        });
    });

    it("still leaves alone what carries no such scope, or only a trace of an editor", () => {
        assert.equal(classifyOrigin(chain, parseHints("", "0::/user.slice\n")).alone, true);
        const hints = parseHints("TERM_PROGRAM=vscode\0", cgroup);
        assert.deepEqual(classifyOrigin(chain, hints), { tool: "VS Code", alone: true });
    });
});

describe("parseHints and isHidden", () => {
    it("reads the environment and the cgroup", () => {
        const environ = "HOME=/home/me\0CLAUDECODE=1\0TERM_PROGRAM=vscode\0";
        const cgroup =
            "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-code-4026.scope\n";
        assert.deepEqual(parseHints(environ, cgroup), {
            claude: true,
            vscode: true,
            service: false,
            desktop: true,
        });
        assert.deepEqual(
            parseHints(
                "X_CLAUDECODE=1\0",
                "0::/user.slice/user@1000.service/app.slice/sleepify.service\n",
            ),
            {
                claude: false,
                vscode: false,
                service: true,
                desktop: false,
            },
        );
        assert.equal(
            parseHints("", "0::/user.slice/user-1000.slice/user@1000.service").service,
            false,
        );
    });

    it("hides the helpers of an editor, not the servers it starts", () => {
        assert.equal(isHidden("/usr/share/code/code --type=utility"), true);
        assert.equal(isHidden("node /app/server.js"), false);
        assert.equal(isHidden("/home/me/.vscode/extensions/x/native-binary/claude"), false);
    });
});

interface Fake {
    pid: number;
    ppid: number;
    name: string;
    cmd: string[];
    start?: number;
    rss?: number;
    tty?: number;
    cwd?: string;
    environ?: string;
    cgroup?: string;
    sockets?: number[];
}

/**
 * Builds a /proc out of described processes: stat lines laid out like the kernel's.
 *
 * @param processes - Processes to describe, each with its parent pid and its socket inodes
 * @param tcp - Content of /proc/net/tcp, empty by default
 * @param tcp6 - Content of /proc/net/tcp6, empty by default
 * @returns The read-only source plus the maps behind it, which a test may edit to age the system
 */
function fakeProc(
    processes: Fake[],
    tcp = "",
    tcp6 = "",
): { source: Source; files: Map<string, string>; links: Map<string, string> } {
    const files = new Map<string, string>([
        ["/proc/net/tcp", tcp],
        ["/proc/net/tcp6", tcp6],
    ]);
    const links = new Map<string, string>();
    for (const proc of processes) {
        const fields = Array.from({ length: 50 }, () => "0");
        fields[0] = "S";
        fields[1] = String(proc.ppid);
        fields[4] = String(proc.tty ?? 0);
        fields[19] = String(proc.start ?? 1000);
        fields[21] = String(proc.rss ?? 100);
        files.set(`/proc/${proc.pid}/stat`, `${proc.pid} (${proc.name}) ${fields.join(" ")}`);
        files.set(`/proc/${proc.pid}/cmdline`, `${proc.cmd.join("\0")}\0`);
        files.set(`/proc/${proc.pid}/environ`, proc.environ ?? "");
        files.set(`/proc/${proc.pid}/cgroup`, proc.cgroup ?? "0::/user.slice\n");
        files.set(`/proc/${proc.pid}/task/${proc.pid}/stat`, "");
        files.set(
            `/proc/${proc.pid}/task/${proc.pid}/children`,
            processes
                .filter((child) => child.ppid === proc.pid)
                .map((child) => child.pid)
                .join(" "),
        );
        links.set(`/proc/${proc.pid}/cwd`, proc.cwd ?? "/home/me/app");
        for (const [fd, inode] of (proc.sockets ?? []).entries()) {
            links.set(`/proc/${proc.pid}/fd/${fd + 3}`, `socket:[${inode}]`);
        }
    }
    const all = () => [...files.keys(), ...links.keys()];
    const source: Source = {
        text: (path) => files.get(path),
        link: (path) => links.get(path),
        exists: (path) => all().includes(path),
        names(path) {
            const prefix = `${path}/`;
            const names = all()
                .filter((p) => p.startsWith(prefix))
                .map((p) => p.slice(prefix.length).split("/")[0]);
            return [...new Set(names)].filter((name): name is string => name !== undefined);
        },
    };
    return { source, files, links };
}

/**
 * Builds the environment of a port reader for the user running the tests.
 *
 * @param uptime - Seconds since boot reported to the reader
 * @returns Reader context with uid 1000, a fixed home and a clock stuck at 0
 */
function context(uptime = 5000) {
    return { uid: 1000, home: "/home/me", uptime: () => uptime, now: () => 0 };
}

/**
 * Builds one line of /proc/net/tcp for a local socket on 127.0.0.1.
 *
 * @param port - Local port, written as four hex digits
 * @param inode - Socket inode that process fd links point to
 * @param uid - Owner of the socket
 * @param state - Hex socket state, 0A meaning listening
 * @returns The line as the kernel prints it
 */
function tcpLine(port: number, inode: number, uid = 1000, state = "0A"): string {
    const hex = port.toString(16).toUpperCase().padStart(4, "0");
    return `   0: 0100007F:${hex} 00000000:0000 ${state} 00000000:00000000 00:00000000 00000000  ${uid}        0 ${inode} 1 0000000000000000 100 0 0 10 0`;
}

describe("createPortReader", () => {
    const systemd: Fake = {
        pid: 1644,
        ppid: 1,
        name: "systemd",
        cmd: ["/usr/lib/systemd/systemd", "--user"],
    };

    it("lists the listeners of the user by lowest port, with memory of their children", () => {
        const { source } = fakeProc(
            [
                systemd,
                {
                    pid: 10,
                    ppid: 1644,
                    name: "node",
                    cmd: ["node", "b.js"],
                    sockets: [501, 502],
                    rss: 1000,
                    start: 3000,
                },
                { pid: 11, ppid: 10, name: "sh", cmd: ["sh"], rss: 25 },
                { pid: 12, ppid: 10, name: "node", cmd: ["node", "w.js"], rss: 75 },
                {
                    pid: 20,
                    ppid: 1644,
                    name: "node",
                    cmd: ["node", "a.js"],
                    sockets: [500],
                    rss: 40,
                    start: 4000,
                },
                { pid: 30, ppid: 1644, name: "nginx", cmd: ["nginx"], sockets: [600] },
            ],
            [
                tcpLine(9000, 501),
                tcpLine(3000, 502),
                tcpLine(4000, 500),
                tcpLine(80, 600, 0),
                tcpLine(5000, 999, 1000, "01"),
            ].join("\n"),
        );
        const listeners = createPortReader(source, context(5000)).read();

        assert.deepEqual(
            listeners.map((l) => [l.pid, l.ports, l.name]),
            [
                [10, [3000, 9000], "b.js"],
                [20, [4000], "a.js"],
            ],
        );
        assert.equal(listeners[0]?.mem, (1000 + 25 + 75) * 4096);
        assert.equal(listeners[0]?.since, 5000 - 30);
        assert.equal(listeners[0]?.project, "~/app");
        assert.equal(listeners[1]?.mem, 40 * 4096);
    });

    it("counts a port open on IPv4 and IPv6 once", () => {
        const { source } = fakeProc(
            [
                systemd,
                { pid: 10, ppid: 1644, name: "node", cmd: ["node", "a.js"], sockets: [1, 2] },
            ],
            tcpLine(8080, 1),
            tcpLine(8080, 2),
        );
        const listeners = createPortReader(source, context()).read();
        assert.deepEqual(
            listeners.map((l) => l.ports),
            [[8080]],
        );
    });

    it("never throws when a process vanished, and forgets it afterwards", () => {
        const proc: Fake = {
            pid: 10,
            ppid: 1644,
            name: "node",
            cmd: ["node", "a.js"],
            sockets: [1],
        };
        const { source, files } = fakeProc([systemd, proc], tcpLine(8080, 1));
        const reader = createPortReader(source, context());
        assert.equal(reader.read().length, 1);

        files.delete("/proc/10/stat");
        assert.deepEqual(reader.read(), []);
        files.delete("/proc/net/tcp");
        assert.deepEqual(reader.read(), []);
    });

    it("skips a socket whose owner cannot be found, and still lists the others", () => {
        const { source } = fakeProc(
            [systemd, { pid: 10, ppid: 1644, name: "node", cmd: ["node", "a.js"], sockets: [1] }],
            [tcpLine(8080, 1), tcpLine(9090, 77)].join("\n"),
        );
        assert.deepEqual(
            createPortReader(source, context())
                .read()
                .map((l) => l.ports),
            [[8080]],
        );
    });

    it("finds the owner again when the socket moves to another process", () => {
        const first: Fake = {
            pid: 10,
            ppid: 1644,
            name: "node",
            cmd: ["node", "a.js"],
            sockets: [1],
        };
        const moved: Fake = { ...first, pid: 40 };
        const before = fakeProc([systemd, first, moved], tcpLine(8080, 1));
        const { source, files, links } = before;
        links.delete("/proc/40/fd/3");
        const reader = createPortReader(source, context());
        assert.equal(reader.read()[0]?.pid, 10);

        // The first process dies; the second one now holds the socket
        for (const path of [...files.keys()]) if (path.startsWith("/proc/10/")) files.delete(path);
        links.delete("/proc/10/fd/3");
        links.set("/proc/40/fd/3", "socket:[1]");
        assert.equal(reader.read()[0]?.pid, 40);
    });

    it("names a worker through its parent and reports who is left alone", () => {
        const { source } = fakeProc(
            [
                systemd,
                {
                    pid: 10,
                    ppid: 1644,
                    name: "node",
                    cmd: [
                        "node",
                        "/app/node_modules/.bin/next",
                        "dev",
                        "-p",
                        "2146",
                        "-p",
                        "2146",
                        "-H",
                        "127.0.0.1",
                    ],
                    environ: "CLAUDECODE=1\0",
                    cwd: "/home/me/app",
                },
                {
                    pid: 11,
                    ppid: 10,
                    name: "next-server (v1",
                    cmd: ["next-server (v15.1.0)"],
                    sockets: [1],
                    environ: "CLAUDECODE=1\0",
                    cwd: "/home/me/app",
                },
            ],
            tcpLine(2146, 1),
        );
        const [listener] = createPortReader(source, context()).read();
        assert.equal(listener?.name, "next dev");
        assert.equal(listener?.tool, "Claude Code");
        assert.equal(listener?.alone, true);
        assert.equal(listener?.project, "~/app");
    });

    it("hides the helpers of the editor and names the git project", () => {
        const { source } = fakeProc(
            [
                systemd,
                {
                    pid: 10,
                    ppid: 1644,
                    name: "code",
                    cmd: ["/usr/share/code/code", "--type=utility"],
                    sockets: [1],
                },
                {
                    pid: 11,
                    ppid: 1644,
                    name: "node",
                    cmd: ["node", "serve.mjs"],
                    sockets: [2],
                    cwd: "/home/me/work/shop/frontend",
                },
                {
                    pid: 12,
                    ppid: 1644,
                    name: "node",
                    cmd: ["node", "x.js"],
                    sockets: [3],
                    cwd: "/home/me/work/shop",
                },
            ],
            [tcpLine(1111, 1), tcpLine(2222, 2), tcpLine(3333, 3)].join("\n"),
        );

        // Only the repository's own folder holds a .git entry
        const repo: Source = {
            ...source,
            exists: (path) => path === "/home/me/work/shop/.git",
        };
        const listeners = createPortReader(repo, context()).read();
        assert.deepEqual(
            listeners.map((l) => [l.name, l.project]),
            [
                ["serve.mjs", "shop/frontend"],
                ["x.js", "shop"],
            ],
        );
    });

    it("falls back to scanning the processes when the kernel has no children files", () => {
        const { source, files } = fakeProc(
            [
                systemd,
                { pid: 10, ppid: 1644, name: "node", cmd: ["node", "a.js"], sockets: [1], rss: 10 },
                { pid: 11, ppid: 10, name: "node", cmd: ["node", "w.js"], rss: 5 },
            ],
            tcpLine(8080, 1),
        );
        for (const path of [...files.keys()]) if (path.endsWith("/children")) files.delete(path);
        const [listener] = createPortReader(source, context()).read();
        assert.equal(listener?.mem, 15 * 4096);
    });
    it("counts a listener that is the child of another one once in the total", () => {
        const { source } = fakeProc(
            [
                systemd,
                {
                    pid: 10,
                    ppid: 1644,
                    name: "node",
                    cmd: ["node", "a.js"],
                    sockets: [1],
                    rss: 100,
                },
                { pid: 11, ppid: 10, name: "node", cmd: ["node", "w.js"], sockets: [2], rss: 30 },
                { pid: 12, ppid: 10, name: "sh", cmd: ["sh"], rss: 5 },
            ],
            [tcpLine(8080, 1), tcpLine(8081, 2)].join("\n"),
        );
        const [parent, child] = createPortReader(source, context()).read();

        // The row of the parent still holds its children, the child is told apart
        assert.equal(parent?.mem, 135 * 4096);
        assert.equal(parent?.shared, 30 * 4096);
        assert.equal(child?.mem, 30 * 4096);
        assert.equal(child?.shared, undefined);
        const held = [parent, child].reduce((sum, l) => sum + l!.mem - (l!.shared ?? 0), 0);
        assert.equal(held, 135 * 4096);
    });

    it("shows the master of a socket shared with its workers, not a worker", () => {
        const { source } = fakeProc(
            [
                systemd,
                { pid: 20, ppid: 1644, name: "gunicorn", cmd: ["gunicorn", "app"], sockets: [1] },
                { pid: 21, ppid: 20, name: "gunicorn", cmd: ["gunicorn", "app"], sockets: [1] },
                { pid: 22, ppid: 20, name: "gunicorn", cmd: ["gunicorn", "app"], sockets: [1] },
            ],
            tcpLine(8000, 1),
        );
        const reader = createPortReader(source, context());
        for (let i = 0; i < 2; i++)
            assert.deepEqual(
                reader.read().map((l) => l.pid),
                [20],
            );
    });

    it("does not climb to the process that adopts orphans, even when it holds the socket", () => {
        const { source } = fakeProc(
            [
                { ...systemd, sockets: [1] },
                { pid: 1700, ppid: 1644, name: "node", cmd: ["node", "s.js"], sockets: [1] },
            ],
            tcpLine(8000, 1),
        );
        assert.deepEqual(
            createPortReader(source, context())
                .read()
                .map((l) => l.pid),
            [1700],
        );
    });

    it("never leaves a name empty: comm, then the executable, then the pid", () => {
        const make = (name: string, exe?: string) => {
            const { source, links } = fakeProc(
                [systemd, { pid: 40, ppid: 1644, name, cmd: [" "], sockets: [1] }],
                tcpLine(8000, 1),
            );
            if (exe) links.set("/proc/40/exe", exe);
            return createPortReader(source, context()).read()[0]?.name;
        };
        assert.equal(make("node"), "node");
        assert.equal(make(" ", "/usr/bin/node"), "node");
        assert.equal(make(" ", "/usr/bin/node (deleted)"), "node");
        assert.equal(make(" "), "40");
    });

    it("keeps reading `children` files after one process vanished mid-reading", () => {
        const others = Array.from({ length: 20 }, (_, i) => ({
            pid: 100 + i,
            ppid: 1644,
            name: "idle",
            cmd: ["idle"],
        }));
        const { source } = fakeProc(
            [
                systemd,
                { pid: 10, ppid: 1644, name: "node", cmd: ["node", "a.js"], sockets: [1], rss: 10 },
                { pid: 11, ppid: 10, name: "node", cmd: ["node", "w.js"], rss: 5 },
                ...others,
            ],
            tcpLine(8080, 1),
        );

        // The first `children` file is gone when read, and so is its thread
        let vanished = false;
        const reads: string[] = [];
        const flaky: Source = {
            ...source,
            text(path) {
                reads.push(path);
                if (!vanished && path.endsWith("/children")) {
                    vanished = true;
                    return undefined;
                }
                return source.text(path);
            },
            exists: (path) =>
                path.endsWith("/task/10/stat") && vanished ? false : source.exists(path),
        };
        const reader = createPortReader(flaky, context());
        reader.read();
        reads.length = 0;
        const [listener] = reader.read();

        // The second reading finds the child without scanning the idle processes
        assert.equal(listener?.mem, 15 * 4096);
        assert.equal(reads.filter((path) => /^\/proc\/1\d\d\/stat$/.test(path)).length, 0);
    });
});
