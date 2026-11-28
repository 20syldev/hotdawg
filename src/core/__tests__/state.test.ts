import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Snapshot } from "../sample.ts";
import { DEFAULT_THRESHOLDS, judge } from "../state.ts";

/**
 * Builds a snapshot where only the measures that matter to the verdict are set.
 *
 * @param part - Measures to set
 * @returns A snapshot, calm unless told otherwise
 */
function snapshot(part: { cpu?: number; temp?: number; used?: number }): Snapshot {
    return {
        cpu: part.cpu ?? 0.1,
        temp: part.temp,
        memory: {
            total: 100,
            used: part.used ?? 10,
            cache: 0,
            free: 90,
            swapTotal: 0,
            swapUsed: 0,
        },
    } as Snapshot;
}

describe("judge", () => {
    it("is calm when nothing is high", () => {
        assert.equal(judge(snapshot({ temp: 50 })).mood, "calm");
    });

    it("turns hot, then critical, with the cause", () => {
        const hot = judge(snapshot({ temp: DEFAULT_THRESHOLDS.hotTemp + 1 }));
        assert.deepEqual(hot, { mood: "hot", cause: "temp" });
        const crit = judge(snapshot({ cpu: 0.99 }));
        assert.deepEqual(crit, { mood: "crit", cause: "load" });
        assert.equal(judge(snapshot({ used: 97 })).cause, "memory");
    });

    it("stays on the higher mood while readings are only a little under it", () => {
        const just = DEFAULT_THRESHOLDS.critTemp - 1;
        assert.equal(judge(snapshot({ temp: just }), "crit").mood, "crit");
    });

    it("falls back once the readings are well under", () => {
        assert.equal(judge(snapshot({ temp: 50 }), "crit").mood, "calm");
    });

    it("follows custom thresholds", () => {
        const limits = { ...DEFAULT_THRESHOLDS, hotTemp: 40 };
        assert.equal(judge(snapshot({ temp: 45 }), "calm", limits).mood, "hot");
    });
});
