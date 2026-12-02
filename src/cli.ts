#!/usr/bin/env node
import { readFileSync } from "node:fs";

import { parseArgs, UsageError } from "./core/args.ts";
import { createSampler } from "./core/sample.ts";
import { DEFAULT_THRESHOLDS, type Thresholds } from "./core/state.ts";
import { startUpdateCheck } from "./core/update.ts";
import { type Messages, messages } from "./i18n/messages.ts";
import { detectLang } from "./lib/format.ts";
import { exitLines } from "./ui/notice.ts";
import { measureSettled, renderOnce } from "./ui/once.ts";
import { parseTheme } from "./ui/theme.ts";
import { runTui } from "./ui/tui.ts";

// Width of the frame printed by --once when the output gives none
const DEFAULT_COLS = 100;

// Height of the frame printed by --once when the output gives none
const DEFAULT_ROWS = 34;

/**
 * Reads the version of the package.
 *
 * @returns The version field of package.json, one folder above the compiled cli.js
 */
function version(): string {
    const url = new URL("../package.json", import.meta.url);
    return (JSON.parse(readFileSync(url, "utf8")) as { version: string }).version;
}

/**
 * Explains a mistake in the command line, in the language of the interface.
 *
 * @param error - What is wrong; its code picks the message and its option and value fill it
 * @param msgs - Texts of the interface, in the language already chosen
 * @returns One line, with no trailing newline
 */
function explain(error: UsageError, msgs: Messages): string {
    if (error.code === "unknownOption") return msgs.cli.unknownOption(error.option);
    if (error.code === "missingValue") return msgs.cli.missingValue(error.option);
    return msgs.cli.invalidValue(error.option, error.value ?? "");
}

/**
 * Reads a size from the environment, for --once in a pipe.
 *
 * @param value - Text of the variable, undefined when it is not set
 * @param fallback - Size when the variable is missing, not a whole number or not positive
 * @returns A positive whole number of cells
 */
function cells(value: string | undefined, fallback: number): number {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Runs the program.
 *
 * @returns The exit code: 0 on success, 2 for a usage error, 1 when there is no terminal
 */
async function main(): Promise<number> {
    let lang = detectLang();
    let msgs = messages(lang);
    let options;
    try {
        options = parseArgs(process.argv.slice(2));
    } catch (error) {
        if (!(error instanceof UsageError)) throw error;
        console.error(`hotdawg: ${explain(error, msgs)}`);
        return 2;
    }
    if (options.lang) {
        lang = options.lang;
        msgs = messages(lang);
    }
    if (options.help) {
        console.log(msgs.cli.usage);
        return 0;
    }
    if (options.version) {
        console.log(version());
        return 0;
    }

    const limits: Thresholds = {
        ...DEFAULT_THRESHOLDS,
        ...(options.hotTemp !== undefined && { hotTemp: options.hotTemp }),
        ...(options.critTemp !== undefined && { critTemp: options.critTemp }),
    };
    const dark = parseTheme(options.theme ?? process.env.HOTDAWG_THEME);
    const sampler = createSampler();

    if (options.json) {
        const readings = await measureSettled(sampler);
        const snap = readings[0]!;
        const procs = [...snap.procs].sort((a, b) => b.cpu - a.cpu).slice(0, 10);
        console.log(JSON.stringify({ ...snap, procs }, null, 2));
        return 0;
    }
    if (options.once) {
        const size = {
            cols: process.stdout.columns || cells(process.env.COLUMNS, DEFAULT_COLS),
            rows: process.stdout.rows || cells(process.env.LINES, DEFAULT_ROWS),
        };
        const tab = Math.min(5, Math.max(0, cells(process.env.HOTDAWG_TAB, 1) - 1));
        console.log(
            (await renderOnce({ sampler, msgs, lang, limits, tab, dark }, size)).join("\n"),
        );
        return 0;
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(`hotdawg: ${msgs.cli.notTerminal}`);
        return 1;
    }

    // Runs while the interface is open, and is dropped on exit if still waiting
    const current = version();
    const update = startUpdateCheck(current, { env: process.env, now: Date.now() });
    const ended = await runTui({
        sampler,
        msgs,
        lang,
        anim: options.anim,
        interval: options.interval,
        limits,
        dark,
    }).catch(async (error: unknown) => {
        await update.finish();
        throw error;
    });

    const latest = await update.finish();
    const cols = process.stdout.columns || DEFAULT_COLS;
    const ending = { mood: ended.mood, update: latest ? { latest, current, cols } : undefined };
    for (const line of exitLines(ended.theme, msgs, ending)) console.log(line);
    return 0;
}

process.exitCode = await main();
