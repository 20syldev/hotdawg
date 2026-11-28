import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { width } from "../../lib/text.ts";
import { renderFrame } from "../frame.ts";
import { LOGO_WIDTH } from "../logo.ts";

import { context } from "./fixtures.ts";

const SIZES: [number, number][] = [
    [160, 50],
    [120, 34],
    [100, 31],
    [80, 24],
    [60, 16],
    [40, 8],
];

describe("renderFrame", () => {
    for (const mood of ["calm", "hot", "crit"] as const) {
        it(`fits every size when the machine is ${mood}`, () => {
            const ctx = context(mood);
            for (const [cols, rows] of SIZES) {
                for (let tab = 0; tab < 6; tab++) {
                    const lines = renderFrame(ctx, tab, cols, rows).canvas.lines(ctx.theme);
                    assert.ok(
                        lines.length <= rows,
                        `${cols}x${rows} tab ${tab}: ${lines.length} lines`,
                    );
                    for (const line of lines)
                        assert.ok(width(line) <= cols, `${cols}x${rows} tab ${tab}: "${line}"`);
                }
            }
        });
    }

    it("tells when the terminal is too small", () => {
        const ctx = context("calm");
        const lines = renderFrame(ctx, 0, 20, 4).canvas.lines(ctx.theme);
        assert.match(lines.join("\n"), /too small/);
    });

    it("shows the critical banner only when critical", () => {
        const crit = renderFrame(context("crit"), 0, 100, 34)
            .canvas.lines(context("crit").theme)
            .join("\n");
        const calm = renderFrame(context("calm"), 0, 100, 34)
            .canvas.lines(context("calm").theme)
            .join("\n");
        assert.match(crit, /NOT fine/);
        assert.doesNotMatch(calm, /NOT fine/);
    });

    it("never lets the stats of the header cover the logo, whatever the processor name", () => {
        const short = context("calm");
        const long = context("calm");
        long.snap = {
            ...long.snap,
            model: "Intel(R) Core(TM) i7-8565U CPU @ 1.80GHz with a name that is far too long",
        };

        // The logo starts at column 17 on the first three rows
        const logoOf = (ctx: typeof short, cols: number) =>
            renderFrame(ctx, 0, cols, 34)
                .canvas.lines(ctx.theme)
                .slice(0, 3)
                .map((line) => [...line].slice(17, 17 + LOGO_WIDTH).join(""));
        for (let cols = 70; cols <= 140; cols++) {
            assert.deepEqual(logoOf(long, cols), logoOf(short, cols), `${cols} columns`);
        }
    });

    it("leaves few empty rows under the overview at any common size", () => {
        const ctx = context("calm");
        for (const cols of [70, 80, 100, 120]) {
            for (let rows = 28; rows <= 50; rows++) {
                const lines = renderFrame(ctx, 0, cols, rows).canvas.lines(ctx.theme);
                const keys = lines.length - 1;
                let blank = 0;
                for (let i = keys - 1; i > 0 && lines[i]!.trim() === ""; i--) blank++;
                assert.ok(blank <= 3, `${cols}x${rows}: ${blank} empty rows above the keys`);
            }
        }
    });

    it("tells where the tabs are, for clicks", () => {
        const frame = renderFrame(context("calm"), 0, 100, 34);
        assert.equal(frame.tabs.length, 6);
        assert.ok(frame.tabs[1]![0] >= frame.tabs[0]![1]);
    });
});
