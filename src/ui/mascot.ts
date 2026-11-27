import type { Mood } from "../core/state.ts";

import type { Canvas } from "./canvas.ts";
import type { Rgb, Theme } from "./theme.ts";

// Width in cells and height in text rows of the picture; two pixels stack in one text row
export const MASCOT_WIDTH = 12;
export const MASCOT_ROWS = 3;

// The pixel letters of the logo are five pixels tall, and so is the dog: its last row stays empty
const FLOOR = 4;

// The dog blinks for one frame every BLINK_EVERY frames; the rest moves every SLOW frames
const BLINK_EVERY = 24;
const SLOW = 2;

// One letter per color of the picture
const PALETTE: Record<string, Rgb> = {
    d: [212, 121, 91],
    e: [170, 86, 62],
    k: [28, 25, 32],
    m: [238, 232, 226],
    t: [186, 186, 204],
    h: [120, 112, 128],
    b: [236, 108, 96],
    w: [250, 250, 250],
    s: [103, 232, 249],
    y: [253, 205, 70],
    o: [251, 146, 60],
    r: [244, 120, 110],
};

// The steam over the mug, as rows of the column above it, one set per phase: a wisp that rises
const STEAM_COLUMN = 10;
const STEAM: number[][] = [[3], [3, 2], [2, 1], [1]];

// The dog sits in the middle, a mug beside it at the height of its chin, the sides left for flames
const DOG = [
    "...dd..dd...",
    "...dddddd...",
    "...dkddkd...",
    "...dddkdd...",
    "....dddd..m.",
    "............",
];

/**
 * Picks a number between 0 and 1 from a column and a frame, so flames flicker the same way
 * on every run and need no random generator.
 *
 * @param column - Column of the picture
 * @param frame - Animation frame
 * @returns A repeatable pseudo-random value
 */
function noise(column: number, frame: number): number {
    return Math.abs(Math.sin(column * 12.9898 + frame * 4.1414) * 43758.5453) % 1;
}

/**
 * Draws the mascot: a small dog with a mug. It blinks now and then and the coffee steams; hot, it
 * blushes and sweats and smoke rises beside it; on fire, its eyes go white and flames flicker
 * on both sides.
 *
 * @param canvas - Canvas to draw on
 * @param theme - Theme, to degrade the colors and pick the glyphs
 * @param x - Column of the left edge
 * @param y - Row of the top edge
 * @param mood - How the machine is doing
 * @param frame - Animation frame; 0 for a still picture
 */
export function drawMascot(
    canvas: Canvas,
    theme: Theme,
    x: number,
    y: number,
    mood: Mood,
    frame: number,
): void {
    if (!theme.unicode) {
        const face = { calm: "(o.o)", hot: "(o.o;)", crit: "(O_O;)" }[mood];
        canvas.put(x, y + 1, `${face} c[_]`, { bold: true });
        return;
    }
    const grid = DOG.map((row) => [...row].map((letter) => (letter === "." ? " " : letter)));

    // Only fills empty cells, so the effects never paint over the dog
    const put = (px: number, py: number, letter: string) => {
        if (grid[py]?.[px] === " ") grid[py]![px] = letter;
    };

    const blink = frame > 0 && frame % BLINK_EVERY === BLINK_EVERY - 1;
    for (const px of [4, 7]) {
        if (blink) grid[2]![px] = "e";
        else if (mood === "crit") grid[2]![px] = "w";
    }
    const step = Math.floor(frame / SLOW);

    if (mood === "calm") {
        for (const row of STEAM[step % STEAM.length]!) put(STEAM_COLUMN, row, "t");
    }

    if (mood === "hot") {
        grid[3]![3] = "b";
        grid[3]![8] = "b";
        put(2, 1 + (step % 4), "s");
        put(9, Math.max(0, 4 - (step % 4)), "h");
        put(10, Math.max(0, 3 - ((step + 2) % 4)), "h");
    }

    // Flames are two columns wide on each side: salmon outside, orange inside, a yellow foot
    if (mood === "crit") {
        for (const [column, outer] of [
            [0, true],
            [1, false],
            [10, false],
            [11, true],
        ] as const) {
            const height = 2 + Math.round(3 * noise(column, step));
            for (let k = 0; k < height; k++) {
                const letter = k === 0 ? "y" : outer ? "r" : "o";
                put(column, FLOOR - k, letter);
            }
        }
    }

    const g = theme.glyphs;
    for (let row = 0; row < MASCOT_ROWS; row++) {
        for (let column = 0; column < MASCOT_WIDTH; column++) {
            const upper = PALETTE[grid[row * 2]![column]!];
            const lower = PALETTE[grid[row * 2 + 1]![column]!];
            if (!upper && !lower) continue;
            if (upper && lower) canvas.put(x + column, y + row, g.upper, { fg: upper, bg: lower });
            else if (upper) canvas.put(x + column, y + row, g.upper, { fg: upper });
            else canvas.put(x + column, y + row, g.lower, { fg: lower });
        }
    }
}
