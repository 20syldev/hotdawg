import type { Lang } from "../lib/format.ts";

/**
 * Parsed command line.
 *
 * The interval is in milliseconds and never under MIN_INTERVAL. The hot and critical
 * temperatures, the language and the theme are absent unless given; the language is "fr" or "en"
 * and the theme is "dark" or "light".
 */
export interface Options {
    help: boolean;
    version: boolean;
    once: boolean;
    json: boolean;
    anim: boolean;
    interval: number;
    hotTemp?: number;
    critTemp?: number;
    lang?: Lang;
    theme?: "dark" | "light";
}

export const DEFAULT_INTERVAL = 1000;
export const MIN_INTERVAL = 250;

/**
 * What is wrong with the command line, translated by the caller.
 */
export type UsageCode = "unknownOption" | "missingValue" | "invalidValue";

/**
 * Error in the command line itself. It carries a code, the option and the value at
 * fault, so the entry point can explain it in the language of the interface.
 */
export class UsageError extends Error {
    readonly code: UsageCode;
    readonly option: string;
    readonly value?: string;

    /**
     * Builds the error.
     *
     * @param code - What is wrong
     * @param option - The option at fault
     * @param value - The value it was given, when there was one
     */
    constructor(code: UsageCode, option: string, value?: string) {
        super(`${code}: ${option}`);
        this.code = code;
        this.option = option;
        this.value = value;
    }
}

/**
 * Reads a number option.
 *
 * @param option - Name of the option, for the error
 * @param value - Text after it
 * @param min - Smallest value accepted
 * @returns The parsed number, guaranteed finite and at least `min`
 * @throws UsageError when the text is missing, not a number, or under the minimum
 */
function number(option: string, value: string | undefined, min: number): number {
    if (value === undefined) throw new UsageError("missingValue", option);
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min)
        throw new UsageError("invalidValue", option, value);
    return parsed;
}

/**
 * Parses the command line.
 *
 * @param argv - Arguments after the script name
 * @returns The options, with defaults for what was not given
 * @throws UsageError for an unknown option or a missing or invalid value
 */
export function parseArgs(argv: string[]): Options {
    const options: Options = {
        help: false,
        version: false,
        once: false,
        json: false,
        anim: true,
        interval: DEFAULT_INTERVAL,
    };
    const args = [...argv];
    while (args.length > 0) {
        const raw = args.shift()!;
        const [name, inline] = raw.startsWith("--") ? raw.split(/=(.*)/s, 2) : [raw, undefined];
        const value = () => inline ?? args.shift();
        switch (name) {
            case "-h":
            case "--help":
                options.help = true;
                break;
            case "-v":
            case "--version":
                options.version = true;
                break;
            case "--once":
                options.once = true;
                break;
            case "--json":
                options.json = true;
                break;
            case "--no-anim":
                options.anim = false;
                break;
            case "--interval":
                options.interval = Math.max(MIN_INTERVAL, number(name, value(), 1));
                break;
            case "--hot-temp":
                options.hotTemp = number(name, value(), 20);
                break;
            case "--crit-temp":
                options.critTemp = number(name, value(), 20);
                break;
            case "--lang": {
                const lang = value();
                if (lang === undefined) throw new UsageError("missingValue", name);
                if (lang !== "fr" && lang !== "en")
                    throw new UsageError("invalidValue", name, lang);
                options.lang = lang;
                break;
            }
            case "--theme": {
                const theme = value();
                if (theme === undefined) throw new UsageError("missingValue", name);
                if (theme !== "dark" && theme !== "light")
                    throw new UsageError("invalidValue", name, theme);
                options.theme = theme;
                break;
            }
            default:
                throw new UsageError("unknownOption", raw);
        }
    }
    return options;
}
