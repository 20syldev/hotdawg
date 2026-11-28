import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    clamp,
    decimal,
    detectLang,
    formatRate,
    formatSize,
    formatUptime,
    percent,
} from "../format.ts";

describe("formatSize", () => {
    it("uses the unit of the language", () => {
        assert.equal(formatSize(1536 * 1024, "en"), "1.5 MB");
        assert.equal(formatSize(1536 * 1024, "fr"), "1,5 Mo");
    });
});

describe("formatRate", () => {
    it("adds a per-second unit", () => {
        assert.equal(formatRate(2048, "en"), "2.0 KB/s");
    });
});

describe("formatUptime", () => {
    it("shows hours and minutes, or minutes alone", () => {
        assert.equal(formatUptime(37800), "10h 30m");
        assert.equal(formatUptime(90), "1m");
    });
});

describe("numbers", () => {
    it("rounds a ratio to a whole percent", () => {
        assert.equal(percent(0.456), "46");
    });

    it("uses a comma in French", () => {
        assert.equal(decimal(1.5, "fr"), "1,5");
        assert.equal(decimal(1.5, "en"), "1.5");
    });

    it("clamps", () => {
        assert.equal(clamp(2), 1);
        assert.equal(clamp(-1), 0);
        assert.equal(clamp(5, 0, 10), 5);
    });
});

describe("detectLang", () => {
    it("prefers HOTDAWG_LANG, then the locale, then English", () => {
        assert.equal(detectLang({ HOTDAWG_LANG: "en", LANG: "fr_FR.UTF-8" }), "en");
        assert.equal(detectLang({ LANG: "fr_FR.UTF-8" }), "fr");
        assert.equal(detectLang({}), "en");
    });
});
