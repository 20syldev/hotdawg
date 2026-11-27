import { ESC } from "../lib/text.ts";

// A report in the SGR format: button, column and row from 1, then M for press or m for release
export const MOUSE = new RegExp(String.raw`${ESC}\[<(\d+);(\d+);(\d+)([Mm])`, "g");

/**
 * What the user did with the mouse; positions start at 0.
 */
export type MouseEvent =
    | { kind: "click"; button: "left" | "right"; x: number; y: number }
    | { kind: "wheel"; direction: 1 | -1; x: number; y: number };

/**
 * Reads one report of the terminal.
 *
 * @param code - Button and modifier bits
 * @param x - Column, from 1
 * @param y - Row, from 1
 * @param final - M for a press or a turn of the wheel, m for a release
 * @returns A plain left or right click or a turn of the wheel, positions from 0; undefined for releases, drags, the middle button and modified clicks
 */
export function parseMouse(
    code: number,
    x: number,
    y: number,
    final: string,
): MouseEvent | undefined {
    if (final !== "M") return undefined;
    if (code === 0) return { kind: "click", button: "left", x: x - 1, y: y - 1 };
    if (code === 2) return { kind: "click", button: "right", x: x - 1, y: y - 1 };
    if (code === 64) return { kind: "wheel", direction: -1, x: x - 1, y: y - 1 };
    if (code === 65) return { kind: "wheel", direction: 1, x: x - 1, y: y - 1 };
    return undefined;
}
