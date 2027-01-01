import { havanaDateParts } from '../utils/dates';

/** "hace unos segundos" / "hace 25 min" / "hace 5 h" / "hace 3 d": how long ago something happened. */
export function formatAgo(at: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return 'hace unos segundos';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

/** "Datos guardados el 31/10/2026": Havana calendar day a cached response was saved (S12). */
export function formatSavedOn(at: number): string {
  const { year, month, day } = havanaDateParts(new Date(at));
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `Datos guardados el ${pad(day)}/${pad(month)}/${year}`;
}
