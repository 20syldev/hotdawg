/**
 * The last values of a measure, oldest first, kept to draw its curve.
 */
export class History {
    private values: number[] = [];
    private readonly size: number;

    /**
     * Creates an empty history.
     *
     * @param size - How many values to keep, 600 by default; past it, each push drops the oldest value
     */
    constructor(size = 600) {
        this.size = size;
    }

    /**
     * Adds a value, dropping the oldest when full.
     *
     * @param value - New sample of the measure, in the unit the curve is drawn in
     */
    push(value: number): void {
        this.values.push(value);
        if (this.values.length > this.size) this.values.shift();
    }

    /**
     * Gives the latest values.
     *
     * @param count - How many values to return; a negative count is clamped to 0 and gives an empty array
     * @returns Up to `count` values, oldest first
     */
    tail(count: number): number[] {
        return this.values.slice(-Math.max(0, count));
    }

    /**
     * Finds the largest value kept.
     *
     * @returns The maximum, 0 when empty
     */
    peak(): number {
        return this.values.length ? Math.max(...this.values) : 0;
    }
}
