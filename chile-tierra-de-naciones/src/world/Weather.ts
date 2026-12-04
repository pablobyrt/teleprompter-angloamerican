import type { World } from './World';
import type { WeatherState } from './types';

/** Weather changes roughly every in-game half day, with seasonal probabilities. */
const TABLE: Record<number, [WeatherState['kind'], number][]> = {
  0: [['clear', 0.4], ['cloudy', 0.25], ['rain', 0.25], ['fog', 0.1]],          // primavera
  1: [['clear', 0.65], ['cloudy', 0.2], ['rain', 0.1], ['fog', 0.05]],          // verano
  2: [['clear', 0.25], ['cloudy', 0.25], ['rain', 0.3], ['fog', 0.15], ['storm', 0.05]], // otoño
  3: [['cloudy', 0.2], ['rain', 0.3], ['snow', 0.3], ['storm', 0.1], ['fog', 0.1]],      // invierno
};

export function updateWeather(world: World, dt: number) {
  const st = world.state;
  st.weatherTimer -= dt;
  const w = st.weather;
  w.intensity += ((w.kind === 'clear' || w.kind === 'cloudy' ? 0 : 1) - w.intensity) * Math.min(1, dt * 0.2);
  if (st.weatherTimer > 0) return;
  st.weatherTimer = 25 + world.random() * 35;
  // forced weather from events
  const forced = st.modifiers.find(m => m.key === 'weather');
  if (forced) { w.kind = (['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'] as const)[forced.value]; return; }
  const tbl = TABLE[world.cal.season];
  let r = world.random();
  for (const [k, p] of tbl) { r -= p; if (r <= 0) { w.kind = k; break; } }
  w.wind = w.kind === 'storm' ? 1 : w.kind === 'rain' ? 0.6 : 0.2 + world.random() * 0.3;
}

export const WEATHER_LABEL: Record<WeatherState['kind'], string> = {
  clear: 'Despejado', cloudy: 'Nublado', rain: 'Lluvia', storm: 'Temporal', fog: 'Niebla', snow: 'Nieve',
};
