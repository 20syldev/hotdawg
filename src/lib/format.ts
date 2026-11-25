/**
 * Language of the interface.
 */
export type Lang = "fr" | "en";

// Unit labels per language, from bytes to terabytes
const UNITS: Record<Lang, string[]> = {
    fr: ["o", "Ko", "Mo", "Go", "To"],
    en: ["B", "KB", "MB", "GB", "TB"],
};

export const KB = 1024;
export const MB = 1024 * KB;
export const GB = 1024 * MB;

/**
 * Picks the interface language from the environment.
 *
 * @param env - Environment to read; HOTDAWG_LANG wins over LC_ALL, LC_MESSAGES and LANG
 * @returns French when the first of these variables starts with "fr", English otherwise
 */
export function detectLang(env: NodeJS.ProcessEnv = process.env): Lang {
    const raw = env.HOTDAWG_LANG ?? env.LC_ALL ?? env.LC_MESSAGES ?? env.LANG ?? "";
    return raw.toLowerCase().startsWith("fr") ? "fr" : "en";
}

/**
 * Writes a number with one decimal, with a comma in French.
 *
 * @param value - Any finite number, rounded by toFixed to the requested digits
 * @param lang - Language of the decimal separator
 * @param digits - Decimal places
 * @returns The number as text
 */
export function decimal(value: number, lang: Lang, digits = 1): string {
    const text = value.toFixed(digits);
    return lang === "fr" ? text.replace(".", ",") : text;
}

/**
 * Formats a size in binary units.
 *
 * @param bytes - Size in bytes, 0 or more
 * @param lang - Language of the unit labels and of the decimal separator
 * @returns One decimal under 100 of the unit ("4,2 Go"), none above or for bytes ("512 o")
 */
export function formatSize(bytes: number, lang: Lang): string {
    const units = UNITS[lang];
    let value = Math.max(0, bytes);
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    const text = unit === 0 || value >= 100 ? String(Math.round(value)) : decimal(value, lang);
    return `${text} ${units[unit]}`;
}

/**
 * Formats a transfer rate.
 *
 * @param bytesPerSecond - Rate in bytes per second
 * @param lang - Language of the units
 * @returns The rate with its unit, such as "2,1 Mo/s"
 */
export function formatRate(bytesPerSecond: number, lang: Lang): string {
    return `${formatSize(bytesPerSecond, lang)}/s`;
}

/**
 * Formats a duration the way `uptime` does.
 *
 * @param seconds - Duration in seconds
 * @returns Days, hours and minutes, the two largest units: "3d 4h", "2h 05m", "7m"
 */
export function formatUptime(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const rest = minutes % 60;
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${String(rest).padStart(2, "0")}m`;
    return `${rest}m`;
}

/**
 * Formats a ratio as a whole percentage.
 *
 * @param ratio - 0 to 1
 * @returns The percentage without its sign: 0.428 gives "43"
 */
export function percent(ratio: number): string {
    return String(Math.round(Math.min(1, Math.max(0, ratio)) * 100));
}

/**
 * Keeps a value inside a range.
 *
 * @param value - Number to limit, no range check on low and high, NaN is returned unchanged
 * @param low - Smallest result
 * @param high - Largest result
 * @returns The value, or the nearest bound
 */
export function clamp(value: number, low = 0, high = 1): number {
    return Math.min(high, Math.max(low, value));
}
