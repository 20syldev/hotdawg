import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_INTERVAL, MIN_INTERVAL, parseArgs, UsageError } from "../args.ts";

describe("parseArgs", () => {
    it("has safe defaults", () => {
        const options = parseArgs([]);
        assert.equal(options.once, false);
        assert.equal(options.json, false);
        assert.equal(options.anim, true);
        assert.equal(options.interval, DEFAULT_INTERVAL);
        assert.equal(options.lang, undefined);
        assert.equal(options.theme, undefined);
    });

    it("reads values given with a space or an equals sign", () => {
        const options = parseArgs([
            "--interval=500",
            "--hot-temp",
            "70",
            "--no-anim",
            "--lang",
            "en",
        ]);
        assert.equal(options.interval, 500);
        assert.equal(options.hotTemp, 70);
        assert.equal(options.anim, false);
        assert.equal(options.lang, "en");
    });

    it("reads the theme, with a space or an equals sign", () => {
        assert.equal(parseArgs(["--theme", "light"]).theme, "light");
        assert.equal(parseArgs(["--theme=dark"]).theme, "dark");
    });

    it("never goes under the minimum interval", () => {
        assert.ok(parseArgs(["--interval", "10"]).interval >= MIN_INTERVAL);
    });

    it("reads the short flags", () => {
        assert.equal(parseArgs(["-h"]).help, true);
        assert.equal(parseArgs(["-v"]).version, true);
    });

    it("says what is wrong", () => {
        const fail = (argv: string[]) => {
            try {
                parseArgs(argv);
            } catch (error) {
                assert.ok(error instanceof UsageError);
                return error;
            }
            assert.fail("expected a UsageError");
        };
        assert.equal(fail(["--nope"]).code, "unknownOption");
        assert.equal(fail(["--interval"]).code, "missingValue");
        assert.equal(fail(["--lang", "de"]).code, "invalidValue");
        assert.equal(fail(["--theme"]).code, "missingValue");
        assert.equal(fail(["--theme", "blue"]).code, "invalidValue");
    });
});
