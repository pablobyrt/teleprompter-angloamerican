/** Calendar: compressed time. 1 day = 120 game seconds, 3 days per season, 4 seasons per year (24-minute year). */
export const DAY_LENGTH = 120;
export const DAYS_PER_SEASON = 3;
/** Balance unit: consumption, spoilage and regrowth rates are expressed per this many seconds, independent of the calendar. */
export const RATE_PERIOD = 60;
export const SEASON_LENGTH = DAY_LENGTH * DAYS_PER_SEASON;
export const YEAR_LENGTH = SEASON_LENGTH * 4;
export const SEASON_NAMES = ['Primavera', 'Verano', 'Otoño', 'Invierno'];

export interface CalendarInfo {
  year: number; season: number; seasonName: string; day: number;
  dayFraction: number; // 0..1, 0 = midnight, 0.5 = noon
  seasonIndex: number;  // absolute season count since start
  seasonProgress: number;
  isNight: boolean;
  daylight: number;     // 0..1 sun strength
}

/**
 * There is no day/night cycle: it is always daytime. Only natural conditions change the light:
 * the season sets the sun's height (low in winter, high in summer) and the weather adds clouds, fog or storms.
 * Sun position per season, as a fraction of a day (0.5 = noon).
 */
const SEASON_SUN = [0.40, 0.44, 0.37, 0.34];

export function calendar(time: number, startSeason = 0): CalendarInfo {
  const seasonIndex = Math.floor(time / SEASON_LENGTH) + startSeason;
  const season = seasonIndex % 4;
  const year = Math.floor(seasonIndex / 4) + 1;
  const day = Math.floor((time % SEASON_LENGTH) / DAY_LENGTH) + 1;
  const dayFraction = SEASON_SUN[season];
  const daylight = 1;
  return {
    year, season, seasonName: SEASON_NAMES[season], day, dayFraction, seasonIndex,
    seasonProgress: (time % SEASON_LENGTH) / SEASON_LENGTH,
    isNight: false, daylight,
  };
}

export function formatDate(c: CalendarInfo): string {
  return `Año ${c.year} · ${c.seasonName}, día ${c.day}`;
}
