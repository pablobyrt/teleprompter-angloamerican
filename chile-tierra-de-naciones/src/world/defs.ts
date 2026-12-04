import buildingsJson from '../data/buildings.json';
import techsJson from '../data/techs.json';
import resourcesJson from '../data/resources.json';
import mision1 from '../data/missions/mision1.json';
import type { Cost } from './types';

/** Typed access to the JSON content definitions (buildings, techs, resources, missions). */
export interface BuildingDef {
  name: string; localName?: string; category: string; description: string;
  cost: Cost; buildTime: number; footprint: [number, number]; hp: number;
  dropoff: boolean; storage: number; housing: number; workers: number;
  produces?: Cost; consumes?: Cost; cycle?: number;
  placement: 'land' | 'fertile' | 'shore'; encyclopedia: string; maxCount?: number;
}
export interface TechDef { name: string; description: string; cost: Cost; effects: Record<string, number>; requires: string[]; nature: string }
export interface ResourceDef { name: string; icon: string; color?: string; era: string; description: string }
export interface ObjectiveDef {
  id: string; text: string; type: string; main: boolean; failable?: boolean;
  resource?: string; building?: string; amount?: number; season?: number; year?: number; minPopulation?: number;
}
export interface MissionDef {
  id: string; campaign: string; title: string; intro: string[]; outro: string[]; seed: number; startSeason: number;
  objectives: ObjectiveDef[];
  start: { resources: Record<string, number>; villagers: number; buildings: string[] };
}

export const BUILDINGS = buildingsJson as unknown as Record<string, BuildingDef>;
export const TECHS = techsJson as unknown as Record<string, TechDef>;
export const RESOURCES = resourcesJson as unknown as Record<string, ResourceDef>;
export const MISSIONS: Record<string, MissionDef> = { mision1: mision1 as unknown as MissionDef };

/** Buildings that block movement (fields and fishing platforms are walkable). */
export const BLOCKING = new Set(['fogon', 'ruka', 'almacen', 'taller']);

export const NODE_RESOURCE: Record<string, 'wood' | 'food' | 'stone' | 'clay' | 'fibers'> = {
  tree: 'wood', araucaria: 'food', berry: 'food', stone: 'stone', clay: 'clay', reeds: 'fibers', meat: 'food',
};
export const NODE_LABEL: Record<string, string> = {
  tree: 'Árbol nativo', araucaria: 'Araucaria (pewen)', berry: 'Arbusto de maqui', stone: 'Afloramiento de piedra',
  clay: 'Depósito de greda', reeds: 'Totoral', meat: 'Presa de caza',
};
export const TREE_SPECIES = ['Coigüe', 'Roble (pellín)', 'Canelo (foye)', 'Arrayán'];

export const FEMALE_NAMES = ['Ayelén', 'Rayén', 'Millaray', 'Llanka', 'Ailín', 'Huenu', 'Liwen', 'Relmu', 'Kallfü', 'Amulén', 'Pewma', 'Ñanku', 'Aliwen', 'Kintu'];
export const MALE_NAMES = ['Nahuel', 'Antü', 'Lefin', 'Kalfü', 'Millán', 'Ñamku', 'Wenu', 'Mañke', 'Likan', 'Kurü', 'Chewki', 'Weke', 'Pichi', 'Lemu'];
export const DYES = [0x2f3d5c, 0x5a2e2a, 0x4a3b2c, 0x2b2b2b, 0x6b5a44, 0x3a4a3a, 0x7a3b2e, 0x5c5248];
