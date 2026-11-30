import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { messages } from "../../i18n/messages.ts";
import { updateNotice } from "../notice.ts";
import { createTheme } from "../theme.ts";

const update = { latest: "1.1.0", current: "1.0.0", cols: 100 };

/**
 * A theme that writes plain text, as for an output that is not a terminal.
 *
 * @returns The theme, with no escape code in what it paints
 */
function plain() {
    return createTheme({ isTTY: false } as NodeJS.WriteStream, { env: {} });
}

describe("updateNotice", () => {
    it("names both versions and the command on one line when it fits", () => {
        assert.deepEqual(updateNotice(plain(), messages("en"), update), [
            "1.1.0 is available, you have 1.0.0: npm i -g hotdawg@latest",
        ]);
    });

    it("speaks French when asked to", () => {
        const [line] = updateNotice(plain(), messages("fr"), update);
        assert.match(line!, /^La 1\.1\.0 est disponible, vous avez la 1\.0\.0 : npm i -g/);
    });

    it("puts the command on its own line when the terminal is too narrow", () => {
        const lines = updateNotice(plain(), messages("en"), { ...update, cols: 40 });
        assert.deepEqual(lines, ["1.1.0 is available, you have 1.0.0:", "npm i -g hotdawg@latest"]);
    });

    it("writes no escape code to a pipe, and colors on a terminal", () => {
        assert.equal(
            updateNotice(plain(), messages("en"), update).join("").includes("\u001b"),
            false,
        );
        const terminal = { isTTY: true, getColorDepth: () => 24 } as NodeJS.WriteStream;
        const colored = createTheme(terminal, { env: {} });
        assert.equal(
            updateNotice(colored, messages("en"), update).join("").includes("\u001b["),
            true,
        );
    });
});
