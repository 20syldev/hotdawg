import type { Snapshot } from "./sample.ts";

// How long the display takes to follow a change: after this long, it has covered 63 % of it
export const SMOOTH_MS = 2000;

/**
 * Creates a smoother for what is drawn, so a core that works by bursts does not flicker.
 * Each measure moves toward the new reading by a share that depends on the time since the last
 * one, so the result does not depend on `--interval`.
 *
 * @param tau - Time constant in milliseconds
 * @returns A function that takes each snapshot in turn and gives the smoothed one
 */
export function createSmoother(tau = SMOOTH_MS): (snap: Snapshot) => Snapshot {
    let last: Snapshot | undefined;
    return (snap) => {
        if (!last || snap.cores.length === 0) {
            last = snap;
            return snap;
        }
        const before = last;
        const share = 1 - Math.exp(-Math.max(0, snap.at - before.at) / tau);
        const toward = (from: number, to: number) => from + (to - from) * share;
        const out: Snapshot = {
            ...snap,
            cores: snap.cores.map((load, i) => toward(before.cores[i] ?? load, load)),
            cpu: toward(before.cpu, snap.cpu),
            down: toward(before.down, snap.down),
            up: toward(before.up, snap.up),
            read: toward(before.read, snap.read),
            write: toward(before.write, snap.write),
            gpu: snap.gpu === undefined ? undefined : toward(before.gpu ?? snap.gpu, snap.gpu),
        };
        last = out;
        return out;
    };
}
