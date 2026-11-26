import type { Proc } from "./sample.ts";

/**
 * What the process list is sorted by.
 */
export type SortKey = "cpu" | "mem" | "name";

export const SORT_KEYS: SortKey[] = ["cpu", "mem", "name"];

/**
 * Sorts processes without touching the list it is given.
 *
 * @param procs - Processes to sort
 * @param key - What to sort by; cpu and memory put the largest first, names go A to Z
 * @returns A new, sorted list
 */
export function sortProcs(procs: Proc[], key: SortKey): Proc[] {
    const list = [...procs];
    if (key === "name") return list.sort((a, b) => a.name.localeCompare(b.name) || a.pid - b.pid);
    return list.sort((a, b) => b[key] - a[key] || a.pid - b.pid);
}

/**
 * Gives the next sort key in the cycle.
 *
 * @param key - Current key
 * @returns The one after it, back to the first at the end
 */
export function nextSort(key: SortKey): SortKey {
    return SORT_KEYS[(SORT_KEYS.indexOf(key) + 1) % SORT_KEYS.length]!;
}
