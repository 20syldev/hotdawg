import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { History } from "../history.ts";
import { nextSort, sortProcs } from "../procs.ts";

const procs = [
    { pid: 1, name: "bravo", cpu: 0.2, mem: 300 },
    { pid: 2, name: "alpha", cpu: 0.9, mem: 100 },
    { pid: 3, name: "charlie", cpu: 0.5, mem: 200 },
];

describe("sortProcs", () => {
    it("sorts by cpu and memory, biggest first", () => {
        assert.deepEqual(
            sortProcs(procs, "cpu").map((proc) => proc.pid),
            [2, 3, 1],
        );
        assert.deepEqual(
            sortProcs(procs, "mem").map((proc) => proc.pid),
            [1, 3, 2],
        );
    });

    it("sorts by name, and leaves the input alone", () => {
        assert.deepEqual(
            sortProcs(procs, "name").map((proc) => proc.name),
            ["alpha", "bravo", "charlie"],
        );
        assert.equal(procs[0]?.name, "bravo");
    });
});

describe("nextSort", () => {
    it("cycles through the keys", () => {
        assert.equal(nextSort("cpu"), "mem");
        assert.equal(nextSort("mem"), "name");
        assert.equal(nextSort("name"), "cpu");
    });
});

describe("History", () => {
    it("keeps the latest values and the peak", () => {
        const history = new History(3);
        [1, 5, 2, 3].forEach((value) => history.push(value));
        assert.deepEqual(history.tail(10), [5, 2, 3]);
        assert.equal(history.peak(), 5);
    });

    it("gives the last values only", () => {
        const history = new History();
        [1, 2, 3, 4].forEach((value) => history.push(value));
        assert.deepEqual(history.tail(2), [3, 4]);
    });
});
