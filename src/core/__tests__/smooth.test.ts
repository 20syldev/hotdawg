import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Snapshot } from "../sample.ts";
import { createSmoother } from "../smooth.ts";

/**
 * Builds a snapshot with only the measures the smoother touches.
 *
 * @param at - Time in milliseconds
 * @param load - Load of every core, and of the machine
 * @returns A snapshot with two cores
 */
function reading(at: number, load: number): Snapshot {
    return {
        at,
        cores: [load, load],
        cpu: load,
        down: load * 100,
        up: 0,
        read: 0,
        write: 0,
    } as Snapshot;
}

describe("createSmoother", () => {
    it("passes the first reading through", () => {
        const smooth = createSmoother(2000);
        assert.equal(smooth(reading(0, 0.5)).cpu, 0.5);
    });

    it("follows a jump from 0 to 100 % in steps, not at once", () => {
        const smooth = createSmoother(2000);
        smooth(reading(0, 0));
        const first = smooth(reading(1000, 1));
        assert.ok(first.cpu > 0.3 && first.cpu < 0.5, `got ${first.cpu}`);
        assert.ok(first.cores[0]! < 0.5);
        const second = smooth(reading(2000, 1));
        assert.ok(second.cpu > first.cpu && second.cpu < 1);
    });

    it("settles on a steady load", () => {
        const smooth = createSmoother(2000);
        smooth(reading(0, 0));
        let last = 0;
        for (let t = 1; t <= 20; t++) last = smooth(reading(t * 1000, 0.8)).cpu;
        assert.ok(Math.abs(last - 0.8) < 0.01);
    });

    it("does not depend on how often it is fed", () => {
        const slow = createSmoother(2000);
        slow(reading(0, 0));
        const once = slow(reading(2000, 1)).cpu;
        const fast = createSmoother(2000);
        fast(reading(0, 0));
        let twice = 0;
        for (const t of [1000, 2000]) twice = fast(reading(t, 1)).cpu;
        assert.ok(Math.abs(once - twice) < 0.02, `${once} vs ${twice}`);
    });
});
