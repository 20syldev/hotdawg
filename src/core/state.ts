import type { Snapshot } from "./sample.ts";

/**
 * How the machine is doing, from calm to on fire.
 */
export type Mood = "calm" | "hot" | "crit";

/**
 * Limits that switch the mood. Temperatures are in degrees, loads between 0 and 1.
 */
export interface Thresholds {
    hotTemp: number;
    critTemp: number;
    hotLoad: number;
    critLoad: number;
    hotMemory: number;
    critMemory: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
    hotTemp: 75,
    critTemp: 90,
    hotLoad: 0.7,
    critLoad: 0.95,
    hotMemory: 0.8,
    critMemory: 0.95,
};

// A mood is left only once the readings fall this far under its limit, so it does not flicker
const SLACK_DEGREES = 3;
const SLACK_RATIO = 0.05;

// Rank of each mood, to compare them
const RANK: Record<Mood, number> = { calm: 0, hot: 1, crit: 2 };

/**
 * What pushes the mood up.
 */
export type Cause = "temp" | "load" | "memory";

/**
 * The mood of the machine and the reading that caused it.
 */
export interface Verdict {
    mood: Mood;
    cause?: Cause;
}

/**
 * Finds the mood a reading asks for, with no memory of the past.
 *
 * @param snapshot - Latest measures
 * @param limits - Thresholds to compare with
 * @param slack - Whether a reading a little under a limit still counts as over it
 * @returns The mood and the reading that raised it
 */
function raw(snapshot: Snapshot, limits: Thresholds, slack: boolean): Verdict {
    const memory = snapshot.memory.total > 0 ? snapshot.memory.used / snapshot.memory.total : 0;
    const checks: [Cause, number, number, number][] = [
        ["temp", snapshot.temp ?? 0, limits.hotTemp, limits.critTemp],
        ["load", snapshot.cpu, limits.hotLoad, limits.critLoad],
        ["memory", memory, limits.hotMemory, limits.critMemory],
    ];
    let verdict: Verdict = { mood: "calm" };
    for (const [cause, value, hot, crit] of checks) {
        const margin = !slack ? 0 : cause === "temp" ? SLACK_DEGREES : SLACK_RATIO;
        const mood: Mood = value >= crit - margin ? "crit" : value >= hot - margin ? "hot" : "calm";
        if (RANK[mood] > RANK[verdict.mood]) verdict = { mood, cause };
    }
    return verdict;
}

/**
 * Decides the mood. It rises as soon as a limit is crossed and falls only once the
 * readings are a little under it.
 *
 * @param snapshot - Latest measures
 * @param previous - Mood of the previous reading, calm at the start
 * @param limits - Thresholds to compare with
 * @returns The new mood and what caused it
 */
export function judge(
    snapshot: Snapshot,
    previous: Mood = "calm",
    limits: Thresholds = DEFAULT_THRESHOLDS,
): Verdict {
    const now = raw(snapshot, limits, false);
    if (RANK[now.mood] >= RANK[previous]) return now;

    // Falling: stay on the old mood while the readings are still within the margin of it
    const held = raw(snapshot, limits, true);
    return RANK[held.mood] >= RANK[previous] ? { mood: previous, cause: held.cause } : now;
}
