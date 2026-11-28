import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    cpuLoad,
    parseCpuStat,
    parseDiskstats,
    parseLoadavg,
    parseMeminfo,
    parseMounts,
    parseNetDev,
    parseProc,
} from "../parse.ts";

describe("parseCpuStat", () => {
    const text = [
        "cpu  100 0 50 800 50 0 0 0 0 0",
        "cpu0 60 0 30 400 10 0 0 0 0 0",
        "cpu1 40 0 20 400 40 0 0 0 0 0",
        "intr 1",
    ].join("\n");

    it("reads the machine and each core", () => {
        const stat = parseCpuStat(text);
        assert.deepEqual(stat.all, { busy: 150, total: 1000 });
        assert.deepEqual(stat.cores, [
            { busy: 90, total: 500 },
            { busy: 60, total: 500 },
        ]);
    });

    it("counts idle and iowait as not busy", () => {
        assert.equal(parseCpuStat("cpu 0 0 0 10 90 0 0 0\n").all.busy, 0);
    });
});

describe("cpuLoad", () => {
    it("is the busy share of the ticks between two readings", () => {
        assert.equal(cpuLoad({ busy: 10, total: 100 }, { busy: 60, total: 200 }), 0.5);
    });

    it("is zero when no tick went by", () => {
        assert.equal(cpuLoad({ busy: 10, total: 100 }, { busy: 10, total: 100 }), 0);
    });
});

describe("parseMeminfo", () => {
    it("derives used, cache and free from what is available", () => {
        const memory = parseMeminfo(
            [
                "MemTotal: 1000 kB",
                "MemFree: 100 kB",
                "MemAvailable: 400 kB",
                "Buffers: 50 kB",
                "Cached: 150 kB",
                "SwapTotal: 200 kB",
                "SwapFree: 150 kB",
            ].join("\n"),
        );
        assert.equal(memory.total, 1000 * 1024);
        assert.equal(memory.used, 600 * 1024);
        assert.equal(memory.cache, 200 * 1024);
        assert.equal(memory.swapTotal, 200 * 1024);
        assert.equal(memory.swapUsed, 50 * 1024);
    });
});

describe("parseNetDev", () => {
    it("skips the loopback and reads bytes in and out", () => {
        const text = [
            "Inter-|   Receive",
            " face |bytes packets",
            "    lo: 500 1 0 0 0 0 0 0 500 1 0 0 0 0 0 0",
            "  eth0: 1000 2 0 0 0 0 0 0 2000 3 0 0 0 0 0 0",
        ].join("\n");
        assert.deepEqual(parseNetDev(text), { eth0: { rx: 1000, tx: 2000 } });
    });
});

describe("parseDiskstats", () => {
    it("sums whole disks only, in 512-byte sectors", () => {
        const text = [
            "   8       0 sda 1 0 100 0 1 0 200 0 0 0 0",
            "   8       1 sda1 1 0 50 0 1 0 50 0 0 0 0",
            " 259       0 nvme0n1 1 0 10 0 1 0 20 0 0 0 0",
            "   7       0 loop0 1 0 999 0 1 0 999 0 0 0 0",
        ].join("\n");
        assert.deepEqual(parseDiskstats(text), { read: 110 * 512, write: 220 * 512 });
    });
});

describe("parseProc", () => {
    const stat = "42 (my (weird) app) S 1 1 1 0 -1 0 0 0 0 0 30 20 0 0 20 0 1 0 1 1 25";

    it("keeps a name with parentheses and spaces", () => {
        const proc = parseProc(42, stat);
        assert.equal(proc?.name, "my (weird) app");
        assert.equal(proc?.ticks, 50);
        assert.equal(proc?.rss, 25 * 4096);
    });

    it("gives up on a line that is cut", () => {
        assert.equal(parseProc(1, "garbage"), undefined);
    });
});

describe("parseMounts", () => {
    it("keeps real filesystems, once per device", () => {
        const text = [
            "/dev/sda1 / ext4 rw 0 0",
            "tmpfs /run tmpfs rw 0 0",
            "/dev/sda1 /mnt/bind ext4 rw 0 0",
            "/dev/nvme0n1p1 /boot/efi vfat rw 0 0",
            "proc /proc proc rw 0 0",
        ].join("\n");
        assert.deepEqual(
            parseMounts(text).map((mount) => mount.path),
            ["/", "/boot/efi"],
        );
    });
});

describe("parseLoadavg", () => {
    it("reads the three averages", () => {
        assert.deepEqual(parseLoadavg("0.52 0.58 0.59 1/500 1234\n"), [0.52, 0.58, 0.59]);
    });
});
