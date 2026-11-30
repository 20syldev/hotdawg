<h1 align="center">
    <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg" />
        <img src="assets/logo-light.svg" alt="hotdawg" width="420" />
    </picture>
</h1>

<p align="center"><em>Hot dawg, can you cook one on your laptop?</em></p>

A tongue-in-cheek system monitor for your terminal. It shows the cores, the load, the memory, the temperature, the disks, the network and the biggest processes, and a pixel dog sits in the middle of it all with his coffee, and keeps calm. The hotter the machine, the more the floor catches fire around him.

<picture>
    <source media="(prefers-color-scheme: light)" srcset="assets/hero-light.svg" />
    <img src="assets/hero-dark.svg" alt="The machine goes from calm to hot to critical, and the dog and the flames follow" />
</picture>

```bash
npx hotdawg
```

No install, no dependency: it reads `/proc` and `/sys` directly, and weighs little enough to leave open in a corner.

## The mood

The dog and the header follow the state of the machine, and the wording follows the dog.

| Mood     | When (defaults)                                   | What you see                                                         |
| -------- | ------------------------------------------------- | -------------------------------------------------------------------- |
| Calm     | Everything is below the thresholds                | `all good`, a green chip, a dog who blinks over his coffee           |
| Hot      | Temperature ≥ 75 °C, load ≥ 70 % or memory ≥ 80 % | `this is fine.`, an amber chip, blush, sweat, smoke                  |
| Critical | Temperature ≥ 90 °C, load ≥ 95 % or memory ≥ 95 % | `this is NOT fine`, a red banner that blinks, high flames, wide eyes |

![The three moods: all good, this is fine, this is NOT fine](assets/moods.svg)

The mood does not flicker on the edge of a threshold: to go back down, readings have to fall a few degrees (or 5 %) under it. Change the temperature thresholds with `--hot-temp` and `--crit-temp`.

## Usage

Run it without installing it, with the tool you already have:

| Tool | Command               |
| ---- | --------------------- |
| npm  | `npx hotdawg`         |
| Bun  | `bunx hotdawg@latest` |
| pnpm | `pnpm dlx hotdawg`    |

```bash
npx hotdawg                       # the interface
npx hotdawg --once                # print one frame and exit
npx hotdawg --json                # print the measures as JSON and exit
npx hotdawg --interval 2000       # measure every 2 seconds
npx hotdawg --no-anim             # no pulse, no flames: lighter, nicer over SSH
npx hotdawg --hot-temp 65 --crit-temp 80
```

### From a clone

```bash
git clone git@github.com:20syldev/hotdawg.git
cd hotdawg
npm install       # also builds dist/
npm link          # puts `hotdawg` on the PATH (or run `node dist/cli.js`)
```

### Tabs

| Tab       | What it shows                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Overview  | The pulse (spikes as high as the load), one bar per core, memory, temperature, then, on a wide terminal, the console of bars, the network, the battery and the top 3 processes |
| CPU       | The model, one history tile per core, the frequency and the temperature                                                                                                        |
| Memory    | Used, cache and free in one bar, the swap, the history, the biggest processes                                                                                                  |
| Disk      | One gauge per mounted disk, and the read and write rates as two curves                                                                                                         |
| Network   | Receive above, send below, with the peaks, then each interface and its totals                                                                                                  |
| Processes | A table with a bar per process, sortable, then the TCP ports your own processes listen on, with a kill that asks first                                                         |

**CPU.** One tile per core with its load and its recent history, laid out to fill the terminal, then the frequency and the temperature.

![The CPU tab](assets/cpu.svg)

**Network.** What comes in grows up, what goes out hangs down from the same line.

![The network tab](assets/network.svg)

**Processes.** A bar per process, the selected row highlighted, and under it the ports your own processes listen on.

![The processes tab](assets/processes.svg)

Drawn from the real interface, on a made-up machine.

The ports are the answer to "what is still running on 3000?". A process that listens shows its lowest port in a `:PORT` column of the table, and a "Listening ports" section lists one line per process: its ports, a short command that names the launcher rather than the worker (`next dev`, not `next-server`), the memory of the process and its direct children, how long ago it started, the project folder, and who started it (a VS Code terminal, Claude Code, tmux, screen, SSH, a systemd user service). A server whose launcher is gone, with nobody at the other end, is marked "left alone" in amber: those are the ones to look at first. The line under the list sums it up: "12 ports · 3 left alone · 3.3 GB held", where each process is counted once. Only your own processes are listed, and the helpers of VS Code, Cursor and Windsurf are left out. Like the rest of the data it is read from `/proc`, so it is Linux only.

When the terminal is short, the least interesting parts go first: the extra rows, then "started by", then the project, then the section collapses to its summary line, then it is the plain table.

The overview shows as much as fits: when the terminal is short or narrow, the least important parts go first (the top 3, then the battery, the network, the console).

The numbers on screen are smoothed over about 2 seconds, so a core that works by bursts does not jump from 0 to 100 % at every measure and the mood does not flicker. `--json` prints the raw readings. Among them, `listeners` lists the processes that listen on a TCP port, by lowest port: `pid`, `ports` (ascending), `name`, `mem` (bytes, the process and its direct children), `shared` (bytes of `mem` that belong to a child listed as a listener of its own, left out when none), `since` (seconds), `project`, `tool` (when a known launcher is recognised) and `alone` (true when nobody is left at the other end). It is empty, and `available.ports` is false, off Linux.

### Keys

| Key                    | Action                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `←` `→`, `tab`         | Previous or next tab                                                                       |
| `1` to `6`             | Go to a tab                                                                                |
| `↑` `↓`, `PgUp` `PgDn` | In Processes, move the selection in the list that has the focus                            |
| `s`                    | In Processes, sort by CPU, memory or name                                                  |
| `l`                    | In Processes, switch between the process table and the ports list                          |
| `k`                    | In Processes, terminate the selected process or listener (`SIGTERM`), after a confirmation |
| `p`                    | Pause                                                                                      |
| `?`                    | Help                                                                                       |
| `q`, `Ctrl+C`          | Quit                                                                                       |
| Click, wheel           | Click a tab to open it; the wheel moves the selection in Processes                         |

### Options

| Option             | Description                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `--once`           | Print one frame and exit (size from the terminal, else `COLUMNS` and `LINES`, else 100x34; `HOTDAWG_TAB=1..6` picks the tab) |
| `--json`           | Print the measures as JSON and exit                                                                                          |
| `--interval <ms>`  | Time between measures (default 1000, at least 250)                                                                           |
| `--no-anim`        | Turn the animations off                                                                                                      |
| `--hot-temp <°C>`  | Temperature of the hot mood (default 75)                                                                                     |
| `--crit-temp <°C>` | Temperature of the critical mood (default 90)                                                                                |
| `--lang <fr\|en>`  | Interface language                                                                                                           |
| `-h`, `--help`     | Print the help                                                                                                               |
| `-v`, `--version`  | Print the version                                                                                                            |

### Environment

| Variable                  | Effect                                                                  |
| ------------------------- | ----------------------------------------------------------------------- |
| `HOTDAWG_LANG=fr\|en`     | Interface language; by default French for a French locale, else English |
| `HOTDAWG_ASCII=1`         | Draw the interface with ASCII glyphs only                               |
| `NO_COLOR`, `FORCE_COLOR` | Disable or force colors                                                 |
| `NO_UPDATE_NOTIFIER=1`    | Never look for a newer version (see below)                              |

The colors follow the terminal: true color, 256 or 16 colors, or none. The background is asked to the terminal (OSC 11, then `COLORFGBG`), and a light background gets a darker palette.

## Update notice

When the interface closes, a line tells you if a newer version exists:

```
1.1.0 is available, you have 1.0.0: npm i -g hotdawg@latest
```

This is the only network call `hotdawg` makes. While the interface is open, it asks the npm registry (`https://registry.npmjs.org/hotdawg/latest`) for the latest version, at most every 12 hours, and keeps the answer in `$XDG_CACHE_HOME/hotdawg/update.json` (`~/.cache` by default). The request carries nothing about you or your machine, never delays the start or the exit, and is dropped when it is not over in time. Nothing is asked with `--once` or `--json`, under `npx` or in CI, nor when `NO_UPDATE_NOTIFIER` is set.

## What it reads

Everything comes from the kernel. The only thing that leaves the machine is the update check described above, and the only thing written is its small cache.

| Measure         | Source                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| Load, cores     | `/proc/stat`, `/proc/loadavg`                                                                              |
| Memory, swap    | `/proc/meminfo`                                                                                            |
| Network         | `/proc/net/dev`, the addresses of the `os` module                                                          |
| Disks           | `/proc/diskstats`, `/proc/mounts`, `statfs`                                                                |
| Processes       | `/proc/<pid>/stat`, read only when a tab shows them                                                        |
| Listening ports | `/proc/net/tcp`, `/proc/net/tcp6`, and `/proc/<pid>/{fd,cmdline,cwd,environ,cgroup}` of your own processes |
| Temperature     | `/sys/class/thermal`, `/sys/class/hwmon` (`k10temp`, `coretemp`… preferred)                                |
| Frequency, GPU  | `/sys/devices/system/cpu/*/cpufreq`, `/sys/class/drm` (AMD)                                                |
| Battery         | `/sys/class/power_supply`                                                                                  |

On another system the `os` module gives the load and the memory, and what it cannot give (temperature, network, disk, processes, listening ports) is marked as unavailable instead of faked.

### Weight

Measures are taken once a second, and the animation runs four frames a second, on the overview and wherever the dog is shown (the steam, the blink and the flames move a few pixels at a time). A frame is diffed against the previous one so only the changed cells are written. The process list is the costly part, so it is read only when shown, at most every 2 seconds (5 on the overview), and kernel threads are skipped between full scans. The listening ports are read only on the Processes tab, at most every 2 seconds, and only for your own processes: a few milliseconds on a quiet machine, and the first reading, which looks for the owner of each socket, takes a fraction of a second. `--no-anim` and a longer `--interval` lower it further.

Measured on a laptop (i7-8565U) while it was busy with other work, so take them as an order of magnitude: 75 to 85 MB of memory up to a 126x40 terminal, of which Node itself takes 40, and 125 MB at 200x60. The processor cost grows with the size of the terminal, as there are more cells to draw: 2 to 5 % of one core at 100x34 (the Processes tab being the costliest), 3 to 5 % at 126x40 and about 7 % at 200x60, with the animation, and about half of that with `--no-anim` (1 % at 100x34, 2 % at 126x40). A terminal too small for the dog, below 70x28, draws no animation at all.

## Scripts

| Script                | Description                                                                   |
| --------------------- | ----------------------------------------------------------------------------- |
| `npm run build`       | Clean `dist/`, then compile `src/` into it (also run by `npm install`)        |
| `npm run dev`         | Compile in watch mode                                                         |
| `npm run clean`       | Remove `dist/`                                                                |
| `npm test`            | Run the tests with `node --test` (Node 22.18+ for TS)                         |
| `npm run check`       | `tsc --noEmit` + ESLint + Prettier (check) + the README images are up to date |
| `npm run screenshots` | Regenerate the images of `assets/` from the real interface                    |
| `npm run format`      | Prettier + ESLint (write)                                                     |

## Conventions

- **Language**: code, comments, commits, documentation and releases are in English. The interface is English by default, with French as a second language (`--lang fr`).
- **Branch**: work happens on `master`.
- **Commits**: a single subject line, `SEVERITY: scope: Description`, no body. Severities `MAJOR`, `MEDIUM`, `MINOR`, `BUILD`, `DOC`; scopes `core`, `ui`, `i18n`, `lib`, `scripts` (the folder name); `BUILD` and `DOC` have no scope. One scope per commit, signed.
- **Style**: Prettier with 4 spaces, double quotes, semicolons, trailing commas and a print width of 100; ESLint v9 flat config. Imports are sorted, and `eslint-disable`, `@ts-ignore` and `@ts-nocheck` are refused.
- **Files**: camelCase names in `src/` (enforced by ESLint), a single lowercase word when possible (`frame.ts`, `procs.ts`). Tests sit next to the code, in `__tests__/`.
- **Comments**: in English and plain ASCII. Every function at the top level of a file, exported or not, has a multi-line JSDoc with a `@param` for each parameter and a `@returns` unless it returns nothing; a one-line JSDoc is refused. A `//` comment is a single line, kept for a nested helper, the header of a constant, or a note on why something is done in a function body; it is always preceded by a blank line and never stacked. Nothing sits before the imports or inside an interface or a type: what a field means goes in the JSDoc above it. A comment never says what the code already says.
- **Dependencies**: none at runtime, only the modules of Node. TypeScript, ESLint and Prettier are development tools.
- **Pictures**: the images of `assets/` are drawn from the real interface by `npm run screenshots`, and `npm run check` fails when they are out of date.
- **Releases**: tag without a `v` prefix (`1.0.0`), empty release title, notes in English that start with a short intro and go on with bullets written from the user's side, each ending with a period.
- **Instructions for contributors live in this README** (this section), not in a per-tool instruction file.

## License

BSD 3-Clause, see [`LICENSE`](LICENSE).
