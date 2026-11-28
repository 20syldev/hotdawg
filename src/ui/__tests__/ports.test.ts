import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Listener } from "../../core/sample.ts";
import type { Lang } from "../../lib/format.ts";
import { width } from "../../lib/text.ts";
import { Canvas } from "../canvas.ts";
import type { Ctx } from "../context.ts";
import { renderFrame } from "../frame.ts";
import { formatSince, portTag, tally } from "../views/ports.ts";
import { confirmLine, drawProcs, planProcs } from "../views/procs.ts";

import { context, portsContext } from "./fixtures.ts";

const UNICODE = { NO_COLOR: "1", LANG: "en_US.UTF-8" };
const ASCII = { NO_COLOR: "1", HOTDAWG_ASCII: "1" };

// Sizes of the collapse test, as columns and rows of the terminal
const SIZES: [number, number][] = [
    [100, 34],
    [100, 24],
    [100, 16],
    [80, 24],
    [60, 20],
    [40, 12],
];

/**
 * Draws the Processes tab and tells which parts of it are on screen.
 *
 * @param ctx - Context of the frame
 * @param cols - Width of the terminal
 * @param rows - Height of the terminal
 * @returns The lines, and what they show
 */
function look(ctx: Ctx, cols: number, rows: number) {
    const frame = renderFrame(ctx, 5, cols, rows);
    const lines = frame.canvas.lines(ctx.theme);
    const text = lines.join("\n");
    const labels = ctx.msgs.labels;
    return {
        lines,
        list: frame.list,
        section: text.includes(labels.listening),
        started: text.includes(labels.startedBy),
        project: text.includes(labels.project),
        summary: /\d+ ports? ·/.test(text),
    };
}

describe("formatSince", () => {
    it("writes the age the way the ports script does", () => {
        assert.equal(formatSince(42, "en"), "42 s");
        assert.equal(formatSince(960, "en"), "16 min");
        assert.equal(formatSince(18_180, "en"), "5 h 03");
        assert.equal(formatSince(190_000, "en"), "2 d 4 h");
        assert.equal(formatSince(190_000, "fr"), "2 j 4 h");
    });

    it("drops the hours from ten days on, so the age fits its 8 cells", () => {
        assert.equal(formatSince(9 * 86_400 + 23 * 3600, "en"), "9 d 23 h");
        assert.equal(formatSince(12 * 86_400 + 18 * 3600, "en"), "12 d");
        assert.equal(formatSince(150 * 86_400, "fr"), "150 j");
        for (const days of [1, 9, 10, 99, 100, 999, 3650]) {
            for (const lang of ["en", "fr"] as Lang[]) {
                assert.ok(formatSince(days * 86_400 + 86_399, lang).length <= 8, `${days} ${lang}`);
            }
        }
    });
});

describe("tally", () => {
    it("counts distinct ports, listeners left alone and memory held", () => {
        const make = (ports: number[], alone: boolean, mem: number): Listener => ({
            pid: 1,
            ports,
            name: "x",
            mem,
            since: 1,
            project: "p",
            alone,
        });
        const result = tally([make([80, 81], true, 10), make([81, 82], false, 5)]);
        assert.deepEqual(result, { ports: 3, alone: 1, held: 15 });
    });

    it("counts a child that listens too once, not in its parent's row as well", () => {
        const make = (mem: number, shared?: number): Listener => ({
            pid: 1,
            ports: [80],
            name: "x",
            mem,
            shared,
            since: 1,
            project: "p",
            alone: false,
        });

        // The parent holds 135 with its child, the child 30: together 135, not 165
        assert.equal(tally([make(135, 30), make(30)]).held, 135);
    });

    it("writes the lowest port and how many more", () => {
        assert.equal(portTag([3000]), ":3000");
        assert.equal(portTag([3000, 3001, 3005]), ":3000 +2");
        assert.equal(portTag([3000, 3001, 3005], false), "3000 +2");
    });
});

describe("Processes tab layout", () => {
    for (const lang of ["en", "fr"] as Lang[]) {
        it(`drops the least interesting parts first (${lang})`, () => {
            const ctx = portsContext({ lang, env: UNICODE });
            const [big, medium, short, wide80, narrow, tiny] = SIZES.map(([cols, rows]) =>
                look(ctx, cols, rows),
            );

            // 100x34: everything
            assert.ok(big!.section && big!.started && big!.project && big!.summary);
            assert.match(big!.lines.join("\n"), /free of|libres sur/);

            // 100x24 and 80x24: fewer rows, STARTED BY gone, PROJECT kept
            for (const view of [medium!, wide80!]) {
                assert.ok(view.section && view.project && view.summary);
                assert.ok(!view.started);
            }

            // 60x20: neither STARTED BY nor PROJECT, the summary keeps the count left alone
            assert.ok(narrow!.section && narrow!.summary);
            assert.ok(!narrow!.started && !narrow!.project);

            // 100x16: no section, the summary and the :PORT column stay
            assert.ok(!short!.section && !short!.list && short!.summary);
            assert.match(short!.lines.join("\n"), /:3000/);

            // 40x12: the plain table, with neither the summary nor the :PORT column
            assert.ok(!tiny!.section && !tiny!.summary);
            assert.doesNotMatch(tiny!.lines.join("\n"), /:3000|PORT/);
            assert.ok(tiny!.lines.join("\n").includes(ctx.msgs.labels.pid));
        });
    }

    it("gives the list fewer rows than the table first", () => {
        const ctx = portsContext({ env: UNICODE });
        const rect = { x: 2, y: 3, w: 96, h: 25 };
        const big = planProcs(rect, ctx);
        const small = planProcs({ ...rect, h: 19 }, ctx);
        assert.equal(big.mode, "list");
        assert.equal(small.mode, "list");
        assert.ok(small.tableRows < big.tableRows && small.listRows < big.listRows);
        assert.ok(small.section.length < big.section.length);
    });

    it("keeps the table alone when ports cannot be read", () => {
        const ctx = portsContext({ env: UNICODE });
        ctx.snap = { ...ctx.snap, available: { ...ctx.snap.available, ports: false } };
        const view = look(ctx, 100, 34);
        assert.ok(!view.section && !view.summary);
        assert.equal(view.list, false);
    });

    it("says so when nothing listens", () => {
        const ctx = portsContext({ env: UNICODE, listeners: 0 });
        const view = look(ctx, 100, 34);
        assert.ok(!view.section && !view.list);
        assert.match(view.lines.join("\n"), /no ports listening/);
    });

    it("fits the rectangle at every size, in both languages and glyph sets", () => {
        for (const lang of ["en", "fr"] as Lang[]) {
            for (const env of [UNICODE, ASCII]) {
                for (const listeners of [0, 1, 12, 60]) {
                    const ctx = portsContext({ lang, env, listeners });
                    for (const focus of ["procs", "ports"] as const) {
                        ctx.focus = focus;
                        for (let rows = 8; rows <= 40; rows += 8) {
                            for (const cols of [40, 60, 100, 160]) {
                                const { lines } = look(ctx, cols, rows);
                                const name = `${lang} ${cols}x${rows} ${listeners} listeners`;
                                assert.ok(lines.length <= rows, name);
                                for (const line of lines) assert.ok(width(line) <= cols, name);
                            }
                        }
                    }
                }
            }
        }
    });

    it("never draws outside a small rectangle", () => {
        const ctx = portsContext({ env: UNICODE });
        for (let w = 1; w <= 30; w += 3) {
            for (let h = 0; h <= 6; h++) {
                const canvas = new Canvas(80, 40);
                drawProcs(canvas, { x: 10, y: 5, w, h }, ctx);
                const lines = canvas.lines(ctx.theme);
                lines.forEach((line, y) => {
                    const inside = y >= 5 && y < 5 + h;
                    if (!inside) assert.equal(line.trim(), "", `${w}x${h} row ${y}`);
                    assert.ok(line.slice(10 + w).trim() === "", `${w}x${h} row ${y}`);
                });
            }
        }
    });

    it("marks the focused list, and only that one", () => {
        const ctx = portsContext({ env: UNICODE });
        const marks = (focus: "procs" | "ports") => {
            ctx.focus = focus;
            const { lines } = look(ctx, 100, 34);
            const title = lines.findIndex((line) => line.includes("Listening ports"));
            return {
                table: lines.slice(0, title).filter((line) => line.includes("▌")).length,
                list: lines.slice(title).filter((line) => line.includes("▌")).length,
            };
        };
        assert.deepEqual(marks("procs"), { table: 1, list: 0 });
        assert.deepEqual(marks("ports"), { table: 0, list: 1 });
    });

    it("offers the key to switch lists only while the list is on screen", () => {
        const ctx = portsContext({ env: UNICODE });
        assert.match(look(ctx, 100, 34).lines.at(-1)!, /l ports/);
        assert.doesNotMatch(look(ctx, 100, 16).lines.at(-1)!, /l ports/);
        ctx.focus = "ports";
        assert.match(look(ctx, 100, 34).lines.at(-1)!, /l processes/);
    });

    it("asks to terminate a listener by its name and ports", () => {
        const ctx = portsContext({ env: UNICODE });
        ctx.confirm = { pid: 4242, name: "next dev", ports: [3000, 3001] };
        assert.match(
            look(ctx, 100, 34).lines.join("\n"),
            /terminate next dev \(ports 3000, 3001, pid 4242\)\?/,
        );
        ctx.confirm = { pid: 4242, name: "next dev" };
        assert.match(look(ctx, 100, 34).lines.join("\n"), /terminate next dev \(4242\)\?/);
    });
});

/**
 * Finds where a label starts and ends in a header line.
 *
 * @param line - The header line
 * @param label - Label to find
 * @returns Its first cell and the cell after its last, or undefined when it is not there
 */
function span(line: string, label: string): [number, number] | undefined {
    const from = line.indexOf(label);
    return from < 0 ? undefined : [from, from + [...label].length];
}

/**
 * Checks that every value of a table sits under its header: its start under the start of a
 * left-aligned label, its end under the end of a right-aligned one.
 *
 * @param rows - The header line, then the lines of the values
 * @param columns - Labels to check, and the side they stick to
 * @param name - What is being checked, for the failure message
 * @returns How many values were checked
 */
function checkAlignment(
    rows: string[],
    columns: [string, "left" | "right"][],
    name: string,
): number {
    const [header, ...values] = rows.map((row) => [...row]);
    const head = header!.join("");
    let checked = 0;
    for (const [label, align] of columns) {
        const at = span(head, label);
        if (!at) continue;
        for (const row of values) {
            if (align === "left") {
                if (row[at[0]] === undefined || row[at[0]] === " ") continue;
                assert.ok(at[0] === 0 || row[at[0] - 1] === " ", `${name}: ${label} starts early`);
            } else {
                if (row[at[1] - 1] === undefined || row[at[1] - 1] === " ") continue;
                assert.ok(
                    row[at[1]] === undefined || row[at[1]] === " ",
                    `${name}: ${label} ends late in "${row.join("")}"`,
                );
            }
            checked++;
        }
    }
    return checked;
}

/**
 * Cuts the lines of a table out of a frame: from its header to the next blank line.
 *
 * @param lines - Lines of the frame
 * @param header - A label that only the header holds
 * @returns The header line and the lines under it
 */
function block(lines: string[], header: string): string[] {
    const start = lines.findIndex((line) => line.includes(header));
    assert.ok(start >= 0, `no header with ${header}`);
    let end = start + 1;
    while (end < lines.length && lines[end]!.trim() !== "") end++;
    return lines.slice(start, end);
}

describe("Processes tab alignment", () => {
    for (const lang of ["en", "fr"] as Lang[]) {
        for (const [cols, rows] of SIZES) {
            it(`puts every header over its values (${lang} ${cols}x${rows})`, () => {
                for (const env of [UNICODE, ASCII]) {
                    const ctx = portsContext({ lang, env });
                    const labels = ctx.msgs.labels;
                    const { lines } = look(ctx, cols, rows);
                    const name = `${lang} ${cols}x${rows}`;
                    const table = block(lines, labels.pid);
                    const hasTable = checkAlignment(
                        table,
                        [
                            [labels.pid, "left"],
                            [labels.name, "left"],
                            [labels.cpu, "right"],
                            [labels.mem, "right"],
                            [labels.port, "left"],
                        ],
                        `${name} table`,
                    );
                    assert.ok(hasTable > 0, `${name}: nothing checked in the table`);

                    const title = lines.findIndex((line) => line.includes(labels.listening));
                    if (title < 0) continue;
                    const section = lines.slice(title + 1);
                    const listed = checkAlignment(
                        block(section, labels.since),
                        [
                            [labels.port, "left"],
                            [labels.name, "left"],
                            [labels.mem, "right"],
                            [labels.since, "right"],
                            [labels.project, "left"],
                            [labels.startedBy, "left"],
                        ],
                        `${name} section`,
                    );
                    assert.ok(listed > 0, `${name}: nothing checked in the section`);
                }
            });
        }
    }

    it("keeps the labels of both languages on the columns they name", () => {
        // French has accents and longer labels: the columns must not move because of them
        const columnsOf = (lang: Lang) => {
            const ctx = portsContext({ lang, env: UNICODE });
            const { lines } = look(ctx, 100, 34);
            const header = lines.find((line) => line.includes(ctx.msgs.labels.since))!;
            return [ctx.msgs.labels.since, ctx.msgs.labels.project, ctx.msgs.labels.startedBy].map(
                (label) => span(header, label)![0],
            );
        };
        const en = columnsOf("en");
        const fr = columnsOf("fr");
        assert.equal(fr[1], en[1]);
        assert.equal(fr[2], en[2]);
    });
});

describe("Processes tab details", () => {
    it("never cuts an age or a port list of the section", () => {
        for (const lang of ["en", "fr"] as Lang[]) {
            for (const env of [UNICODE, ASCII]) {
                const ctx = portsContext({ lang, env });
                const [first, second] = ctx.listeners!;
                first!.since = 12 * 86_400 + 18 * 3600;
                first!.ports = [3002, 3003, 3004];
                second!.since = 150 * 86_400;
                second!.ports = [65535, 65534, 65533, 65532];
                for (let cols = 60; cols <= 160; cols += 4) {
                    const { lines, section } = look(ctx, cols, 40);
                    if (!section) continue;
                    const text = lines.join("\n");
                    const name = `${lang} ${cols}`;
                    assert.match(text, lang === "fr" ? /12 j(?!\S)/ : /12 d(?!\S)/, name);
                    assert.match(text, lang === "fr" ? /150 j(?!\S)/ : /150 d(?!\S)/, name);
                    assert.match(text, /3002 \+2(?!\S)/, name);
                    assert.match(text, /65535 \+3(?!\S)/, name);
                }
            }
        }
    });

    it("never takes a part back when the terminal gets wider", () => {
        // A part kept at 63 columns must still be there at 64 and above
        for (const lang of ["en", "fr"] as Lang[]) {
            const ctx = portsContext({ lang, env: UNICODE });
            for (const rows of [16, 20, 24, 26, 30, 34, 40, 50]) {
                let before: ReturnType<typeof look> | undefined;
                for (let cols = 40; cols <= 180; cols++) {
                    const now = look(ctx, cols, rows);
                    const name = `${lang} ${cols}x${rows}`;
                    if (before) {
                        for (const part of ["section", "started", "project", "summary"] as const) {
                            assert.ok(!before[part] || now[part], `${name} lost ${part}`);
                        }
                    }
                    before = now;
                }
            }
        }
    });

    it("always ends the kill confirmation with its choice, whatever the width", () => {
        for (const lang of ["en", "fr"] as Lang[]) {
            const ctx = portsContext({ lang, env: UNICODE });
            const choice = `[${ctx.msgs.keys.yes[0]}/${ctx.msgs.keys.no[0]}]`;
            const targets = [
                { pid: 41263, name: "chrome (headless)", ports: [3000, 3001] },
                { pid: 1234567, name: "tsx watch src/index.ts", ports: [3002, 3003, 3004, 3005] },
                { pid: 4242, name: "next dev" },
                { pid: 99, name: "x".repeat(200), ports: [65535] },
            ];
            for (const target of targets) {
                ctx.confirm = target;
                for (let cols = 40; cols <= 120; cols++) {
                    const name = `${lang} ${cols} ${target.name.slice(0, 12)}`;
                    const line = confirmLine(ctx, target, cols - 4);
                    assert.ok(width(line) <= cols - 4, name);
                    assert.ok(line.trimEnd().endsWith(choice), name);

                    const shown = look(ctx, cols, 24).lines.filter((l) => l.includes(choice));
                    assert.equal(shown.length, 1, name);
                }
            }
        }

        const ctx = portsContext({ env: UNICODE });
        const target = { pid: 41263, name: "chrome (headless)", ports: [3000, 3001] };
        assert.match(
            confirmLine(ctx, target, 96),
            /^ terminate chrome \(headless\) \(ports 3000, 3001, pid 41263\)\? {2}\[y\/n\] $/,
        );
    });

    it("keeps the key to switch lists while the list is on screen", () => {
        for (const lang of ["en", "fr"] as Lang[]) {
            const ctx = portsContext({ lang, env: UNICODE });
            for (const cols of [60, 70, 80, 90, 100]) {
                const frame = renderFrame(ctx, 5, cols, 34);
                assert.ok(frame.list, `${lang} ${cols}: list on screen`);
                const hint = frame.canvas.lines(ctx.theme).at(-1)!;
                assert.match(hint, new RegExp(`l ${ctx.msgs.keys.ports}`), `${lang} ${cols}`);
            }
        }
    });

    it("tells apart ports not read yet from nothing listening", () => {
        const ctx = portsContext({ env: UNICODE, listeners: 0 });
        ctx.portsRead = false;
        const text = look(ctx, 100, 34).lines.join("\n");
        assert.match(text, /have not been read yet/);
        assert.doesNotMatch(text, /no ports listening/);
        ctx.portsRead = true;
        assert.match(look(ctx, 100, 34).lines.join("\n"), /no ports listening/);
    });

    it("tells the mouse which row holds which item", () => {
        const ctx = portsContext({ env: UNICODE });
        ctx.listSelected = 7;
        ctx.selected = 3;
        const frame = renderFrame(ctx, 5, 100, 34);
        const lines = frame.canvas.lines(ctx.theme);
        const { procs, ports } = frame.areas!;
        assert.ok(ports);
        for (let i = 0; i < procs.rows; i++) {
            const pid = ctx.procs[procs.first + i]!.pid;
            assert.match(lines[procs.y + i]!, new RegExp(`^\\s*▌?\\s*${pid}\\b`), `table ${i}`);
        }
        for (let i = 0; i < ports.rows; i++) {
            const port = ctx.listeners![ports.first + i]!.ports[0];
            assert.match(lines[ports.y + i]!, new RegExp(`\\b${port}\\b`), `list ${i}`);
        }

        assert.ok(procs.first <= 3 && 3 < procs.first + procs.rows);
        assert.ok(ports.first <= 7 && 7 < ports.first + ports.rows);
        assert.equal(renderFrame(ctx, 5, 100, 16).areas?.ports, undefined);
        assert.equal(renderFrame(ctx, 0, 100, 34).areas, undefined);
    });
});

describe("Help box", () => {
    it("keeps every line inside its border at 80 columns, in both languages", () => {
        for (const lang of ["en", "fr"] as Lang[]) {
            for (const env of [UNICODE, ASCII]) {
                const ctx = context("calm", { lang, env });
                const frame = renderFrame(ctx, 5, 80, 24, { help: true });
                const lines = frame.canvas.lines(ctx.theme);
                const v = ctx.theme.glyphs.v;
                const top = lines.findIndex((line) => line.includes(ctx.msgs.help.title));
                const rows = lines.slice(top, top + ctx.msgs.help.lines.length + 1);
                for (const row of rows) {
                    assert.ok(row.trimEnd().endsWith(v), `${lang} "${row}"`);
                    assert.ok(!row.includes(ctx.theme.glyphs.ellipsis), `${lang} "${row}"`);
                }
            }
        }
    });

    it("cuts its text instead of spilling out of the border on a small terminal", () => {
        for (const lang of ["en", "fr"] as Lang[]) {
            const ctx = context("calm", { lang, env: UNICODE });
            for (const [cols, rows] of [
                [60, 16],
                [50, 14],
                [40, 12],
            ] as const) {
                const lines = renderFrame(ctx, 5, cols, rows, { help: true }).canvas.lines(
                    ctx.theme,
                );
                const v = ctx.theme.glyphs.v;
                const top = lines.findIndex((line) =>
                    line.includes(ctx.msgs.help.title.slice(0, 3)),
                );
                assert.ok(top >= 0, `${lang} ${cols}`);
                for (const row of lines.slice(top, top + ctx.msgs.help.lines.length)) {
                    assert.ok(row.trimEnd().endsWith(v), `${lang} ${cols}x${rows} "${row}"`);
                }
            }
        }
    });
});
