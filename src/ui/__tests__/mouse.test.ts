import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseMouse } from "../mouse.ts";

describe("parseMouse", () => {
    it("reads a left click with its position from 0", () => {
        assert.deepEqual(parseMouse(0, 21, 26, "M"), {
            kind: "click",
            button: "left",
            x: 20,
            y: 25,
        });
    });

    it("tells where the wheel turned, so the list under the pointer can scroll", () => {
        assert.deepEqual(parseMouse(65, 21, 26, "M"), {
            kind: "wheel",
            direction: 1,
            x: 20,
            y: 25,
        });
        assert.deepEqual(parseMouse(64, 1, 1, "M"), { kind: "wheel", direction: -1, x: 0, y: 0 });
    });

    it("ignores releases and other buttons", () => {
        assert.equal(parseMouse(0, 1, 1, "m"), undefined);
        assert.equal(parseMouse(1, 1, 1, "M"), undefined);
    });
});
