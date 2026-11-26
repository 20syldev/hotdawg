import { readdirSync, readFileSync, statfsSync } from "node:fs";
import {
    cpus,
    freemem,
    hostname,
    loadavg,
    networkInterfaces,
    release,
    totalmem,
    uptime,
} from "node:os";

import {
    cpuLoad,
    type CpuStat,
    type DiskCounter,
    type Memory,
    type MountEntry,
    type NetCounter,
    parseCpuStat,
    parseDiskstats,
    parseLoadavg,
    parseMeminfo,
    parseMounts,
    parseNetDev,
    parseProc,
    type ProcStat,
} from "./parse.ts";
import { createPortReader } from "./ports.ts";

// Clock ticks per second of /proc/[pid]/stat on Linux
const USER_HZ = 100;

// Zone names that describe the processor, best first
const CPU_SENSORS = ["k10temp", "coretemp", "zenpower", "x86_pkg_temp", "cpu_thermal", "cpu"];

/**
 * A process and how much of the machine it takes.
 *
 * The cpu field is a share of one core, so 2.1 means two cores and a bit more. The mem field is
 * the resident memory in bytes.
 */
export interface Proc {
    pid: number;
    name: string;
    cpu: number;
    mem: number;
}

/**
 * A process of the user that listens on TCP ports, with what tells whether anyone still
 * watches it.
 *
 * The ports are ascending. The name is a short command: the launcher of a server rather than its
 * worker. The mem field is the resident memory in bytes of the process and its direct children,
 * and shared is the part of it that belongs to a child listed as a listener of its own, so a
 * total subtracts it to count once; it is left out when there is none. The since field is in
 * seconds, and project is the folder it runs in, relative to the home folder when inside it. The
 * tool is the name of what started it when a known one is recognised ("VS Code"), and alone is
 * true when its launcher is gone and it keeps running with nobody at the other end.
 */
export interface Listener {
    pid: number;
    ports: number[];
    name: string;
    mem: number;
    shared?: number;
    since: number;
    project: string;
    tool?: string;
    alone: boolean;
}

/**
 * A mounted disk and its usage, in bytes.
 */
export interface Mount {
    device: string;
    path: string;
    used: number;
    total: number;
}

/**
 * A network interface, its address and its totals since boot.
 */
export interface Iface {
    name: string;
    address?: string;
    rx: number;
    tx: number;
}

/**
 * State of the battery.
 *
 * The level is the charge from 0 to 1. The minutes are those left on battery or to full, and
 * are absent when the kernel does not give enough to tell.
 */
export interface Battery {
    level: number;
    charging: boolean;
    minutes?: number;
}

/**
 * What a sensor or counter can give on this machine, so the interface hides the rest.
 */
export interface Available {
    temp: boolean;
    net: boolean;
    disk: boolean;
    procs: boolean;
    ports: boolean;
    battery: boolean;
    gpu: boolean;
}

/**
 * Everything measured at one instant.
 *
 * Listeners are ordered by lowest port and stay empty until a reading asks for them. The time
 * is an epoch in milliseconds and the uptime is in seconds. Network and disk rates (down, up,
 * read, write) are bytes per second. The temperature is in degrees Celsius, the frequency in
 * GHz and the gpu load from 0 to 1; those three are absent when no sensor gives them.
 */
export interface Snapshot {
    at: number;
    host: string;
    kernel: string;
    model: string;
    uptime: number;
    cores: number[];
    cpu: number;
    ghz?: number;
    load: [number, number, number];
    temp?: number;
    gpu?: number;
    memory: Memory;
    down: number;
    up: number;
    ifaces: Iface[];
    mounts: Mount[];
    read: number;
    write: number;
    procs: Proc[];
    listeners: Listener[];
    battery?: Battery;
    available: Available;
}

/**
 * Reads the machine. The first call to `sample` only measures a baseline, so loads and
 * rates need two calls. The options ask for the process list, how often to refresh it
 * (procsEvery, in milliseconds, overriding the default delay), and the listening ports.
 */
export interface Sampler {
    sample: (options?: { procs?: boolean; procsEvery?: number; ports?: boolean }) => Snapshot;
}

/**
 * Reads a file, as text.
 *
 * @param path - File to read
 * @returns The content, or undefined when the file is missing or unreadable
 */
function read(path: string): string | undefined {
    try {
        return readFileSync(path, "utf8");
    } catch {
        return undefined;
    }
}

/**
 * Reads a whole number from a file.
 *
 * @param path - File holding one number
 * @returns The number, or undefined when the file is missing or does not hold one
 */
function readNumber(path: string): number | undefined {
    const value = Number(read(path)?.trim());
    return Number.isFinite(value) && read(path) !== undefined ? value : undefined;
}

/**
 * Lists a directory.
 *
 * @param path - Directory
 * @returns Entry names, empty when it cannot be read
 */
function list(path: string): string[] {
    try {
        return readdirSync(path);
    } catch {
        return [];
    }
}

/**
 * Finds the temperature of the processor.
 *
 * @returns Degrees Celsius of the first processor sensor, else the hottest sensor, else undefined
 */
function readTemp(): number | undefined {
    const found: { name: string; deg: number }[] = [];
    for (const zone of list("/sys/class/thermal").filter((n) => n.startsWith("thermal_zone"))) {
        const milli = readNumber(`/sys/class/thermal/${zone}/temp`);
        if (milli === undefined) continue;
        found.push({
            name: read(`/sys/class/thermal/${zone}/type`)?.trim() ?? "",
            deg: milli / 1000,
        });
    }
    for (const hwmon of list("/sys/class/hwmon")) {
        const name = read(`/sys/class/hwmon/${hwmon}/name`)?.trim() ?? "";
        const milli = readNumber(`/sys/class/hwmon/${hwmon}/temp1_input`);
        if (milli !== undefined) found.push({ name, deg: milli / 1000 });
    }
    for (const wanted of CPU_SENSORS) {
        const hit = found.find((sensor) => sensor.name.toLowerCase().includes(wanted));
        if (hit) return Math.round(hit.deg);
    }
    const hottest = Math.max(...found.map((sensor) => sensor.deg));
    return Number.isFinite(hottest) ? Math.round(hottest) : undefined;
}

/**
 * Averages the current frequency of the cores.
 *
 * @returns Gigahertz, or undefined when the kernel does not expose cpufreq
 */
function readGhz(): number | undefined {
    const values: number[] = [];
    for (const cpu of list("/sys/devices/system/cpu").filter((n) => /^cpu\d+$/.test(n))) {
        const khz = readNumber(`/sys/devices/system/cpu/${cpu}/cpufreq/scaling_cur_freq`);
        if (khz !== undefined) values.push(khz);
    }
    if (values.length === 0) return undefined;
    return values.reduce((a, b) => a + b, 0) / values.length / 1_000_000;
}

/**
 * Finds the busy share of an AMD graphics card.
 *
 * @returns 0 to 1, or undefined without a card that reports it
 */
function readGpu(): number | undefined {
    for (const card of list("/sys/class/drm").filter((n) => /^card\d+$/.test(n))) {
        const busy = readNumber(`/sys/class/drm/${card}/device/gpu_busy_percent`);
        if (busy !== undefined) return busy / 100;
    }
    return undefined;
}

/**
 * Reads the battery.
 *
 * @returns Level, state and remaining time of the first battery, or undefined on a desktop
 */
function readBattery(): Battery | undefined {
    const dir = list("/sys/class/power_supply").find((name) => /^BAT/.test(name));
    if (!dir) return undefined;
    const base = `/sys/class/power_supply/${dir}`;
    const capacity = readNumber(`${base}/capacity`);
    if (capacity === undefined) return undefined;
    const status = read(`${base}/status`)?.trim() ?? "";
    const charging = status === "Charging";
    const now = readNumber(`${base}/energy_now`) ?? readNumber(`${base}/charge_now`);
    const full = readNumber(`${base}/energy_full`) ?? readNumber(`${base}/charge_full`);
    const rate = readNumber(`${base}/power_now`) ?? readNumber(`${base}/current_now`);
    let minutes: number | undefined;
    if (rate && rate > 0 && now !== undefined) {
        const left =
            status === "Discharging" ? now : charging && full !== undefined ? full - now : 0;
        minutes = left > 0 ? Math.round((left / rate) * 60) : undefined;
    }
    return { level: capacity / 100, charging: charging || status === "Full", minutes };
}

/**
 * Finds the processor model.
 *
 * @returns The model name, from /proc/cpuinfo or the os module
 */
function readModel(): string {
    const line = /^model name\s*:\s*(.+)$/m.exec(read("/proc/cpuinfo") ?? "");
    const raw = line?.[1] ?? cpus()[0]?.model ?? "CPU";
    return raw
        .replace(/\((?:R|TM)\)/gi, "")
        .replace(/\s+/g, " ")
        .replace(/\s+\w+-Core Processor$/i, "")
        .trim();
}

/**
 * Measures the usage of the mounted disks.
 *
 * @param mounts - Filesystems to measure
 * @returns Used and total bytes of each, skipping those that cannot be read
 */
function readMounts(mounts: MountEntry[]): Mount[] {
    const result: Mount[] = [];
    for (const mount of mounts) {
        try {
            const stats = statfsSync(mount.path);
            const total = stats.blocks * stats.bsize;
            if (total > 0) {
                result.push({
                    device: mount.device,
                    path: mount.path,
                    total,
                    used: total - stats.bfree * stats.bsize,
                });
            }
        } catch {
            // A mount that went away or that is not ours to read
        }
    }
    return result;
}

/**
 * Reads every process.
 *
 * @param skip - Pids to leave out, filled with the kernel threads found when `learn` is set
 * @param learn - Whether to add the kernel threads of this scan to `skip`
 * @returns Raw counters of the processes that could be read
 */
function readProcs(skip: Set<number>, learn: boolean): ProcStat[] {
    const result: ProcStat[] = [];
    for (const entry of list("/proc")) {
        if (!/^\d+$/.test(entry)) continue;
        const pid = Number(entry);
        if (skip.has(pid)) continue;
        const stat = read(`/proc/${entry}/stat`);
        const proc = stat ? parseProc(pid, stat) : undefined;
        if (!proc) continue;

        // Kernel threads hold no memory and are not worth a read at every refresh
        if (learn && proc.rss === 0) skip.add(pid);
        result.push(proc);
    }
    return result;
}

/**
 * Finds the address of each interface.
 *
 * @returns The first IPv4 address of each interface by name
 */
function addresses(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [name, infos] of Object.entries(networkInterfaces())) {
        const v4 = infos?.find((info) => info.family === "IPv4");
        if (v4) result[name] = v4.address;
    }
    return result;
}

/**
 * Creates the sampler. On Linux it reads /proc and /sys; elsewhere it falls back to what
 * the os module gives, and the matching entries of `available` are false.
 *
 * @returns The sampler
 */
export function createSampler(): Sampler {
    return build();
}

// Sensors move slowly: they are read again after this long, not at every sample
const SENSOR_TTL = 3000;

// Reading every process is the costly part: the list is refreshed at most this often
const PROCS_TTL = 2000;

// Listening ports are read at most this often: each reading walks the processes that own them
const PORTS_TTL = 2000;

// Kernel threads are forgotten, and looked at again, this often
const SKIP_TTL = 60_000;

// Disk usage and addresses move even more slowly
const SLOW_TTL = 15_000;

/**
 * Builds the sampler; kept apart so the cached readings sit in one closure.
 *
 * @returns A sampler whose first reading only sets the baseline
 */
function build(): Sampler {
    const linux = process.platform === "linux";
    const host = hostname().split(".")[0] ?? "host";
    const kernel = `${process.platform === "linux" ? "Linux" : process.platform} ${release().split("-")[0]}`;
    const model = readModel();
    const mountList = linux ? parseMounts(read("/proc/mounts") ?? "") : [];

    let lastAt = 0;
    let lastCpu: CpuStat | undefined;
    let lastNet: Record<string, NetCounter> = {};
    let lastDisk: DiskCounter | undefined;
    let lastProcs = new Map<number, ProcStat>();
    let procsAt = 0;
    const skip = new Set<number>();
    let skipAt = 0;
    let cores: number[] = [];
    let cpu = 0;
    let down = 0;
    let up = 0;
    let readRate = 0;
    let writeRate = 0;
    let procs: Proc[] = [];
    const portReader = linux ? createPortReader() : undefined;
    let listeners: Listener[] = [];
    let portsAt = 0;

    let sensors: { at: number; temp?: number; ghz?: number; gpu?: number; battery?: Battery } = {
        at: -Infinity,
    };
    let slow: { at: number; mounts: Mount[]; ips: Record<string, string> } = {
        at: -Infinity,
        mounts: [],
        ips: {},
    };

    return {
        sample(options = {}) {
            const at = Date.now();
            const seconds = lastAt ? (at - lastAt) / 1000 : 0;

            const stat = linux ? parseCpuStat(read("/proc/stat") ?? "") : fromOs();
            if (lastCpu && seconds > 0) {
                cores = stat.cores.map((times, i) => cpuLoad(lastCpu!.cores[i] ?? times, times));
                cpu = cpuLoad(lastCpu.all, stat.all);
            }
            lastCpu = stat;

            const memory = linux ? parseMeminfo(read("/proc/meminfo") ?? "") : memoryFromOs();

            const nets = linux ? parseNetDev(read("/proc/net/dev") ?? "") : {};
            if (seconds > 0) {
                down = 0;
                up = 0;
                for (const [name, counter] of Object.entries(nets)) {
                    const before = lastNet[name];
                    if (!before) continue;
                    down += Math.max(0, counter.rx - before.rx) / seconds;
                    up += Math.max(0, counter.tx - before.tx) / seconds;
                }
            }
            lastNet = nets;

            const disk = linux ? parseDiskstats(read("/proc/diskstats") ?? "") : undefined;
            if (disk && lastDisk && seconds > 0) {
                readRate = Math.max(0, disk.read - lastDisk.read) / seconds;
                writeRate = Math.max(0, disk.write - lastDisk.write) / seconds;
            }
            lastDisk = disk;

            // Until a first list exists, a short gap is enough; after that, the full delay
            const due =
                at - procsAt >= (options.procsEvery ?? PROCS_TTL) ||
                (procs.length === 0 && at - procsAt >= 200);
            if (linux && options.procs && due) {
                // A full scan now and then, so reused pids and new kernel threads are not missed
                if (at - skipAt >= SKIP_TTL) {
                    skip.clear();
                    skipAt = at;
                }
                const now = new Map(readProcs(skip, true).map((proc) => [proc.pid, proc]));
                const span = procsAt ? (at - procsAt) / 1000 : 0;
                if (span > 0) {
                    procs = [...now.values()].map((proc) => {
                        const before = lastProcs.get(proc.pid);
                        const delta = before ? Math.max(0, proc.ticks - before.ticks) : 0;
                        return {
                            pid: proc.pid,
                            name: proc.name,
                            cpu: delta / USER_HZ / span,
                            mem: proc.rss,
                        };
                    });
                }
                lastProcs = now;
                procsAt = at;
            }

            if (portReader && options.ports && at - portsAt >= PORTS_TTL) {
                listeners = portReader.read();
                portsAt = at;
            }

            if (at - sensors.at >= SENSOR_TTL) {
                sensors = linux
                    ? {
                          at,
                          temp: readTemp(),
                          ghz: readGhz(),
                          gpu: readGpu(),
                          battery: readBattery(),
                      }
                    : { at };
            }
            if (at - slow.at >= SLOW_TTL) {
                slow = { at, mounts: readMounts(mountList), ips: addresses() };
            }
            const { temp, gpu, battery, ghz } = sensors;
            const ips = slow.ips;
            lastAt = at;

            return {
                at,
                host,
                kernel,
                model,
                uptime: uptime(),
                cores,
                cpu,
                ghz,
                load: linux
                    ? parseLoadavg(read("/proc/loadavg") ?? "")
                    : (loadavg() as [number, number, number]),
                temp,
                gpu,
                memory,
                down,
                up,
                ifaces: Object.entries(nets).map(([name, counter]) => ({
                    name,
                    address: ips[name],
                    rx: counter.rx,
                    tx: counter.tx,
                })),
                mounts: slow.mounts,
                read: readRate,
                write: writeRate,
                procs,
                listeners,
                battery,
                available: {
                    temp: temp !== undefined,
                    net: linux,
                    disk: linux,
                    procs: linux,
                    ports: linux,
                    battery: battery !== undefined,
                    gpu: gpu !== undefined,
                },
            };
        },
    };
}

/**
 * Reads the cores through the os module, for systems without /proc.
 *
 * @returns Busy and total ticks of the machine and of each core
 */
function fromOs(): CpuStat {
    const cores = cpus().map((cpu) => {
        const { user, nice, sys, idle, irq } = cpu.times;
        const total = user + nice + sys + idle + irq;
        return { busy: total - idle, total };
    });
    const all = cores.reduce(
        (sum, core) => ({ busy: sum.busy + core.busy, total: sum.total + core.total }),
        { busy: 0, total: 0 },
    );
    return { all, cores };
}

/**
 * Reads memory through the os module, for systems without /proc.
 *
 * @returns Total and used memory; the cache and swap are unknown
 */
function memoryFromOs(): Memory {
    const total = totalmem();
    const free = freemem();
    return { total, used: total - free, cache: 0, free, swapTotal: 0, swapUsed: 0 };
}
