/**
 * Counters of one CPU line of /proc/stat, in clock ticks.
 */
export interface CpuTimes {
    busy: number;
    total: number;
}

/**
 * Parsed /proc/stat: the machine as a whole and each core.
 */
export interface CpuStat {
    all: CpuTimes;
    cores: CpuTimes[];
}

/**
 * Memory of the machine, in bytes.
 */
export interface Memory {
    total: number;
    used: number;
    cache: number;
    free: number;
    swapTotal: number;
    swapUsed: number;
}

/**
 * Total bytes seen by one network interface since boot.
 */
export interface NetCounter {
    rx: number;
    tx: number;
}

/**
 * Bytes read and written by every whole disk since boot.
 */
export interface DiskCounter {
    read: number;
    write: number;
}

/**
 * Raw facts about one process, from /proc/[pid]/stat.
 */
export interface ProcStat {
    pid: number;
    name: string;
    ticks: number;
    rss: number;
}

/**
 * A mounted filesystem worth showing.
 */
export interface MountEntry {
    device: string;
    path: string;
    type: string;
}

// Filesystems backed by a disk; everything else (tmpfs, proc, overlay, squashfs) is noise
const REAL_FS = new Set([
    "ext2",
    "ext3",
    "ext4",
    "btrfs",
    "xfs",
    "f2fs",
    "vfat",
    "exfat",
    "ntfs",
    "ntfs3",
    "zfs",
]);

// Whole disks: partitions are counted through them, and loop or ram devices are ignored
const WHOLE_DISK = /^(?:sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+)$/;

const SECTOR = 512;
const PAGE = 4096;

/**
 * Reads the cpu lines of /proc/stat.
 *
 * @param text - Content of /proc/stat
 * @returns Busy and total ticks of the machine and of each core, in core order
 */
export function parseCpuStat(text: string): CpuStat {
    const all: CpuTimes = { busy: 0, total: 0 };
    const cores: CpuTimes[] = [];
    for (const line of text.split("\n")) {
        const match = /^cpu(\d*)\s+(.*)$/.exec(line);
        if (!match) continue;
        const fields = match[2]!.trim().split(/\s+/).map(Number);

        // user nice system idle iowait irq softirq steal: idle and iowait are not work
        const total = fields.slice(0, 8).reduce((sum, value) => sum + (value || 0), 0);
        const times = { busy: total - (fields[3] ?? 0) - (fields[4] ?? 0), total };
        if (match[1] === "") Object.assign(all, times);
        else cores[Number(match[1])] = times;
    }
    return { all, cores: cores.filter(Boolean) };
}

/**
 * Turns two readings of the counters into a load.
 *
 * @param before - Earlier counters
 * @param after - Later counters
 * @returns Share of the time spent working, 0 to 1; 0 when no tick went by
 */
export function cpuLoad(before: CpuTimes, after: CpuTimes): number {
    const total = after.total - before.total;
    if (total <= 0) return 0;
    return Math.min(1, Math.max(0, (after.busy - before.busy) / total));
}

/**
 * Reads /proc/meminfo.
 *
 * @param text - Content of /proc/meminfo
 * @returns Memory in bytes; `used` leaves out what the kernel can reclaim as cache
 */
export function parseMeminfo(text: string): Memory {
    const kb: Record<string, number> = {};
    for (const line of text.split("\n")) {
        const match = /^(\w+):\s+(\d+)/.exec(line);
        if (match) kb[match[1]!] = Number(match[2]);
    }
    const total = (kb.MemTotal ?? 0) * 1024;
    const available = (kb.MemAvailable ?? kb.MemFree ?? 0) * 1024;
    const cache = ((kb.Cached ?? 0) + (kb.Buffers ?? 0) + (kb.SReclaimable ?? 0)) * 1024;
    const swapTotal = (kb.SwapTotal ?? 0) * 1024;
    return {
        total,
        used: Math.max(0, total - available),
        cache: Math.min(cache, available),
        free: Math.max(0, available - Math.min(cache, available)),
        swapTotal,
        swapUsed: Math.max(0, swapTotal - (kb.SwapFree ?? 0) * 1024),
    };
}

/**
 * Reads /proc/net/dev.
 *
 * @param text - Content of /proc/net/dev
 * @returns Bytes received and sent per interface, loopback left out
 */
export function parseNetDev(text: string): Record<string, NetCounter> {
    const result: Record<string, NetCounter> = {};
    for (const line of text.split("\n")) {
        const match = /^\s*([^:\s]+):\s*(.*)$/.exec(line);
        if (!match || match[1] === "lo") continue;
        const fields = match[2]!.trim().split(/\s+/).map(Number);
        result[match[1]!] = { rx: fields[0] ?? 0, tx: fields[8] ?? 0 };
    }
    return result;
}

/**
 * Reads /proc/diskstats.
 *
 * @param text - Content of /proc/diskstats
 * @returns Bytes read and written by every whole disk, partitions not counted twice
 */
export function parseDiskstats(text: string): DiskCounter {
    const result: DiskCounter = { read: 0, write: 0 };
    for (const line of text.split("\n")) {
        const fields = line.trim().split(/\s+/);
        if (!WHOLE_DISK.test(fields[2] ?? "")) continue;
        result.read += Number(fields[5] ?? 0) * SECTOR;
        result.write += Number(fields[9] ?? 0) * SECTOR;
    }
    return result;
}

/**
 * Reads /proc/[pid]/stat, which holds the cpu ticks and the resident pages.
 *
 * @param pid - Process id, copied unchanged into the result since the directory name is not read here
 * @param stat - Content of /proc/[pid]/stat; the name sits in parentheses and may hold spaces
 * @returns The name, the cpu ticks used so far and the resident memory in bytes, or undefined if unreadable
 */
export function parseProc(pid: number, stat: string): ProcStat | undefined {
    const open = stat.indexOf("(");
    const close = stat.lastIndexOf(")");
    if (open < 0 || close < open) return undefined;
    const fields = stat.slice(close + 2).split(" ");

    // After the name: state is field 0, utime and stime are fields 11 and 12, rss is field 21
    const ticks = Number(fields[11]) + Number(fields[12]);
    const pages = Number(fields[21]);
    if (Number.isNaN(ticks) || Number.isNaN(pages)) return undefined;
    return { pid, name: stat.slice(open + 1, close), ticks, rss: pages * PAGE };
}

/**
 * Reads /proc/mounts.
 *
 * @param text - Content of /proc/mounts
 * @returns The filesystems backed by a disk, one per device
 */
export function parseMounts(text: string): MountEntry[] {
    const seen = new Set<string>();
    const result: MountEntry[] = [];
    for (const line of text.split("\n")) {
        const [device, path, type] = line.split(" ");
        if (!device || !path || !type || !REAL_FS.has(type) || seen.has(device)) continue;
        seen.add(device);
        result.push({
            device: device.replace(/^\/dev\//, ""),
            path: path.replace(/\\040/g, " "),
            type,
        });
    }
    return result;
}

/**
 * Reads /proc/loadavg.
 *
 * @param text - Content of /proc/loadavg
 * @returns The 1, 5 and 15 minute load averages
 */
export function parseLoadavg(text: string): [number, number, number] {
    const [a, b, c] = text.trim().split(/\s+/).map(Number);
    return [a ?? 0, b ?? 0, c ?? 0];
}
