import { sortProcs } from "../core/procs.ts";
import type { Sampler, Snapshot } from "../core/sample.ts";
import { createSmoother } from "../core/smooth.ts";
import { judge, type Thresholds } from "../core/state.ts";
import type { Messages } from "../i18n/messages.ts";
import type { Lang } from "../lib/format.ts";

import { colorsOf } from "./canvas.ts";
import { renderFrame } from "./frame.ts";
import { createTheme, darkFromEnv } from "./theme.ts";
import { createCurves, record, sleep } from "./tui.ts";
import { createPulse } from "./widgets.ts";

// Time between two readings, long enough for loads and rates to mean something
const SETTLE_MS = 400;

// Readings kept after the first one, which is thrown away
const READINGS = 3;

/**
 * Takes a few readings a moment apart, so loads and rates mean something.
 *
 * @param sampler - Sampler read several times; its first reading only primes the loads and rates
 * @param ports - Whether to read the listening ports too, so the output can show them
 * @returns Every reading after a first one thrown away, the latest first
 */
export async function measureSettled(sampler: Sampler, ports = true): Promise<Snapshot[]> {
    const readings: Snapshot[] = [];
    sampler.sample({ procs: true, ports });
    for (let i = 0; i < READINGS; i++) {
        await sleep(SETTLE_MS);
        readings.unshift(sampler.sample({ procs: true, ports }));
    }
    return readings;
}

/**
 * Draws one frame of the overview, as lines of text.
 *
 * @param options - Sampler, texts, language, thresholds, the index of the tab to draw and the palette
 * @param size - Columns and rows to draw for, in cells
 * @returns The lines, colored when the output is a terminal or FORCE_COLOR is set
 */
export async function renderOnce(
    options: {
        sampler: Sampler;
        msgs: Messages;
        lang: Lang;
        limits: Thresholds;
        tab: number;
        dark?: boolean;
    },
    size: { cols: number; rows: number },
): Promise<string[]> {
    const theme = createTheme(process.stdout, { dark: options.dark ?? darkFromEnv() });
    const colors = colorsOf(theme);

    const readings = await measureSettled(options.sampler);
    const smooth = createSmoother();
    const snap = [...readings].reverse().map(smooth).at(-1)!;
    const curves = createCurves();
    for (const reading of [...readings].reverse()) record(curves, reading);

    const pulse = createPulse();
    pulse.offset = 40;

    const frame = renderFrame(
        {
            theme,
            colors,
            msgs: options.msgs,
            lang: options.lang,
            snap,
            curves,
            verdict: judge(snap, "calm", options.limits),
            frame: 3,
            anim: true,
            pulse,
            procs: sortProcs(
                snap.procs.filter((proc) => proc.pid !== process.pid),
                "cpu",
            ),
            selected: 0,
            sort: "cpu",
            listeners: snap.listeners,
            focus: "procs",
            listSelected: 0,
        },
        options.tab,
        size.cols,
        size.rows,
    );
    return frame.canvas.lines(theme);
}
