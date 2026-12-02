import type { Messages } from "./messages.ts";

export const en: Messages = {
    tabs: ["Overview", "CPU", "Memory", "Disk", "Network", "Processes"],
    moods: {
        calm: {
            label: "all good",
            phrases: [
                "nothing to report, the dog is having coffee",
                "dead calm, the dog is enjoying it",
                "the room is cool, so is the coffee",
            ],
        },
        hot: {
            label: "this is fine.",
            phrases: [
                "it's getting warm, but this is fine",
                "a bit hot in here, this is fine",
                "the fan is working, this is fine",
            ],
        },
        crit: {
            label: "this is NOT fine",
            phrases: [
                "the room is on fire, the dog stays calm",
                "everything burns, the dog sips its coffee",
                "it keeps climbing, the dog does not move",
            ],
        },
    },
    banner: {
        temp: (deg) => `this is NOT fine · ${deg} °C · close something`,
        load: (percent) => `this is NOT fine · CPU at ${percent}% · close something`,
        memory: (percent) => `this is NOT fine · memory at ${percent}% · close something`,
    },
    labels: {
        cores: "cores",
        load: "load",
        loadGlobal: "overall load",
        ram: "RAM",
        swap: "SWAP",
        disk: "DISK",
        temp: "TEMP",
        gpu: "GPU",
        freq: "freq",
        battery: "battery",
        charging: "charging",
        left: (minutes) =>
            `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")} left`,
        historic: "history",
        used: "used",
        cache: "cache",
        free: "free",
        biggest: "biggest eaters",
        top: "top",
        read: "read",
        write: "write",
        io: "input / output",
        receive: "receive",
        send: "send",
        peak: "peak",
        interfaces: "interfaces",
        down: "disconnected",
        total: "total",
        pid: "PID",
        name: "NAME",
        cpu: "CPU",
        mem: "MEM",
        port: "PORT",
        since: "SINCE",
        project: "PROJECT",
        startedBy: "STARTED BY",
        listening: "Listening ports",
        ports_n: (count) => (count === 1 ? "1 port" : `${count} ports`),
        alone: "left alone",
        alone_n: (count) => (count === 0 ? "none left alone" : `${count} left alone`),
        held: (size) => `${size} held`,
        freeOf: (free, total) => `${free} free of ${total}`,
        noPorts: "no ports listening, the dog is bored",
        portsPending: "paused, the ports have not been read yet",
        unavailable: "unavailable on this system",
        tooSmall: "terminal too small",
        cores_n: (count) => `${count} cores`,
        confirmKill: (name, pid) => `terminate ${name} (${pid})?`,
        confirmKillPorts: (name, pid, ports, count) =>
            `terminate ${name} (${count === 1 ? "port" : "ports"} ${ports}, pid ${pid})?`,
        killed: (name) => `${name} terminated`,
        killFailed: (name) => `could not terminate ${name}`,
    },
    keys: {
        quit: "quit",
        pause: "pause",
        tabs: "tabs",
        goto: "go to",
        help: "help",
        sort: "sort",
        pick: "pick",
        kill: "kill",
        ports: "ports",
        procs: "processes",
        yes: "yes",
        no: "no",
        close: "close",
    },
    help: {
        title: "Help",
        lines: [
            ["← →, tab", "switch tab"],
            ["1-6", "go to a tab"],
            ["↑ ↓, pgup pgdn", "pick a process or a port"],
            ["l", "switch between processes and ports"],
            ["s", "sort the processes (CPU, memory, name)"],
            ["k", "terminate the picked process or port, after confirming"],
            ["p", "pause"],
            ["?", "this help"],
            ["q, ctrl+c", "quit"],
        ],
    },
    cli: {
        usage: `Usage: hotdawg [options]

A tongue-in-cheek system monitor: cores, load, memory, disk, network,
and a dog who keeps calm while the room catches fire.

Options:
  --once                print one frame and exit
  --json                print the measures as JSON and exit
  --interval <ms>       time between measures (default 1000, at least 250)
  --no-anim             turn the animations off (pulse, flames)
  --hot-temp <°C>       temperature that turns to "this is fine." (default 75)
  --crit-temp <°C>      temperature that turns to "this is NOT fine" (default 90)
  --lang <fr|en>        language of the interface
  --theme <dark|light>  palette to use, without asking the terminal for its background
  -h, --help            print this help
  -v, --version         print the version

Environment: HOTDAWG_LANG, HOTDAWG_THEME, HOTDAWG_ASCII=1, NO_COLOR, NO_UPDATE_NOTIFIER.`,
        unknownOption: (option) => `unknown option: ${option}`,
        missingValue: (option) => `${option} needs a value`,
        invalidValue: (option, value) => `invalid value for ${option}: ${value}`,
        notTerminal: "a terminal is needed; use --once or --json in a pipe.",
        updateAvailable: (latest, current) => `${latest} is available, you have ${current}:`,
        exit: {
            calm: "all good, see you next time.",
            hot: "it was getting warm, but this is fine.",
            crit: "the room was on fire, the dog stayed calm.",
        },
    },
};
