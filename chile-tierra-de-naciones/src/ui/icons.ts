import { RESOURCES } from '../world/defs';
import type { Cost } from '../world/types';
export const icon = (k: string) => RESOURCES[k]?.icon ?? '';
export const rname = (k: string) => RESOURCES[k]?.name ?? k;
export const costText = (c: Cost) => Object.entries(c).filter(([, v]) => v).map(([k, v]) => `${v}${icon(k)}`).join(' ');
