import type { History } from "../core/history.ts";
import type { SortKey } from "../core/procs.ts";
import type { Listener, Proc, Snapshot } from "../core/sample.ts";
import type { Verdict } from "../core/state.ts";
import type { Messages } from "../i18n/messages.ts";
import type { Lang } from "../lib/format.ts";

import type { Colors } from "./canvas.ts";
import type { Theme } from "./theme.ts";
import type { PulseState } from "./widgets.ts";

/**
 * The curves of the measures worth drawing over time: processor, memory, network down and up,
 * disk read and write. The cores array holds one history per core, grown as cores are seen.
 */
export interface Curves {
    cpu: History;
    ram: History;
    down: History;
    up: History;
    read: History;
    write: History;
    cores: History[];
}

/**
 * What a key press can ask to terminate: a process, or a listening process with its ports.
 * The ports are those it listens on, and are set only when it was picked from the list of
 * listening ports.
 */
export interface Target {
    pid: number;
    name: string;
    ports?: number[];
}

/**
 * Which list of the Processes tab the keys act on.
 */
export type Focus = "procs" | "ports";

/**
 * Everything a view needs to draw one frame.
 *
 * The procs are in display order, for the list and the top. The listeners are the listening
 * processes in display order, and the ones of the snapshot when left out. The focus is the list
 * the keys act on, the processes when left out, and is ignored while the ports are hidden.
 * The portsRead flag is false until the listening ports were read once, and counts as true when
 * left out. The listSelected index points at the selected listener. The confirm target is the
 * process or listener waiting for a yes or a no before it is terminated.
 */
export interface Ctx {
    theme: Theme;
    colors: Colors;
    msgs: Messages;
    lang: Lang;
    snap: Snapshot;
    curves: Curves;
    verdict: Verdict;
    frame: number;
    anim: boolean;
    pulse: PulseState;
    procs: Proc[];
    selected: number;
    sort: SortKey;
    listeners?: Listener[];
    focus?: Focus;
    portsRead?: boolean;
    listSelected?: number;
    confirm?: Target;
    notice?: string;
}
