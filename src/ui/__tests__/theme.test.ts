import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseTheme } from "../theme.ts";

describe("parseTheme", () => {
    it("reads dark and light, in any case", () => {
        assert.equal(parseTheme("dark"), true);
        assert.equal(parseTheme("LIGHT"), false);
    });

    it("leaves the choice to the probe for anything else", () => {
        assert.equal(parseTheme(undefined), undefined);
        assert.equal(parseTheme(""), undefined);
        assert.equal(parseTheme("blue"), undefined);
    });
});
