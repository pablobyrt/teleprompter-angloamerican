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

export function calendar(time: number, startSeason = 0): CalendarInfo {
  // the game starts at 07:00 of day 1
  const t = time + DAY_LENGTH * 0.29;
  const seasonIndex = Math.floor(time / SEASON_LENGTH) + startSeason;
  const season = seasonIndex % 4;
  const year = Math.floor(seasonIndex / 4) + 1;
  const day = Math.floor((time % SEASON_LENGTH) / DAY_LENGTH) + 1;
  const dayFraction = (t % DAY_LENGTH) / DAY_LENGTH;
  const sun = Math.sin((dayFraction - 0.25) * Math.PI * 2); // -1..1, 1 at noon
  const daylight = Math.max(0, Math.min(1, sun * 1.6 + 0.35));
  return {
    year, season, seasonName: SEASON_NAMES[season], day, dayFraction, seasonIndex,
    seasonProgress: (time % SEASON_LENGTH) / SEASON_LENGTH,
    isNight: daylight < 0.25, daylight,
  };
}

export function formatDate(c: CalendarInfo): string {
  const h = Math.floor(c.dayFraction * 24), m = Math.floor((c.dayFraction * 24 - h) * 60);
  return `Año ${c.year} · ${c.seasonName}, día ${c.day} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
