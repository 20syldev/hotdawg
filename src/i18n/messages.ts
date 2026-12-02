import type { Lang } from "../lib/format.ts";

import { en } from "./en.ts";
import { fr } from "./fr.ts";

/**
 * Texts of one mood: the status label and the lines the dog says.
 */
export interface MoodText {
    label: string;
    phrases: string[];
}

/**
 * Every text of the interface in one language. Texts the program builds from numbers are
 * functions, so each language orders the words its own way.
 */
export interface Messages {
    tabs: [string, string, string, string, string, string];
    moods: { calm: MoodText; hot: MoodText; crit: MoodText };
    banner: {
        temp: (deg: number) => string;
        load: (percent: number) => string;
        memory: (percent: number) => string;
    };
    labels: {
        cores: string;
        load: string;
        loadGlobal: string;
        ram: string;
        swap: string;
        disk: string;
        temp: string;
        gpu: string;
        freq: string;
        battery: string;
        charging: string;
        left: (minutes: number) => string;
        historic: string;
        used: string;
        cache: string;
        free: string;
        biggest: string;
        top: string;
        read: string;
        write: string;
        io: string;
        receive: string;
        send: string;
        peak: string;
        interfaces: string;
        down: string;
        total: string;
        pid: string;
        name: string;
        cpu: string;
        mem: string;
        port: string;
        since: string;
        project: string;
        startedBy: string;
        listening: string;
        ports_n: (count: number) => string;
        alone: string;
        alone_n: (count: number) => string;
        held: (size: string) => string;
        freeOf: (free: string, total: string) => string;
        noPorts: string;
        portsPending: string;
        unavailable: string;
        tooSmall: string;
        cores_n: (count: number) => string;
        confirmKill: (name: string, pid: number) => string;
        confirmKillPorts: (name: string, pid: number, ports: string, count: number) => string;
        killed: (name: string) => string;
        killFailed: (name: string) => string;
    };
    keys: {
        quit: string;
        pause: string;
        tabs: string;
        goto: string;
        help: string;
        sort: string;
        pick: string;
        kill: string;
        ports: string;
        procs: string;
        yes: string;
        no: string;
        close: string;
    };
    help: { title: string; lines: [string, string][] };
    cli: {
        usage: string;
        unknownOption: (option: string) => string;
        missingValue: (option: string) => string;
        invalidValue: (option: string, value: string) => string;
        notTerminal: string;
        updateAvailable: (latest: string, current: string) => string;
        exit: { calm: string; hot: string; crit: string };
    };
}

/**
 * Picks the texts of a language.
 *
 * @param lang - Language of the interface
 * @returns Its messages
 */
export function messages(lang: Lang): Messages {
    return lang === "fr" ? fr : en;
}
