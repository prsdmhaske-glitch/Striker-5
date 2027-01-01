export type TeamSide = 'HOME' | 'AWAY';
export type PlayerPosition = 'GK' | 'DEF' | 'MID' | 'FWD';
export interface PlayerAttributes {
  pace: number; shooting: number; passing: number; dribbling: number;
  defending: number; physicality: number; stamina: number;
}
export interface SeedPlayer {
  id: string; name: string; position: PlayerPosition; age: number;
  overall: number; attributes: PlayerAttributes; countryCode: string;
}
export interface SeedClub { id: string; name: string; shortName: string; countryCode: string; leagueId: string; primary: string; secondary: string; }
export interface SeedLeague { id: string; name: string; countryCode: string; tier: number; }
export interface MatchConfig { durationMinutes: 3 | 5 | 8; halfLengthSeconds: number; }
export const MATCH_DURATIONS: readonly MatchConfig[] = [
  { durationMinutes: 3, halfLengthSeconds: 90 },
  { durationMinutes: 5, halfLengthSeconds: 150 },
  { durationMinutes: 8, halfLengthSeconds: 240 },
] as const;
export function clampAttribute(value: number): number {
  if (!Number.isFinite(value)) throw new Error('Attribute must be a finite number');
  return Math.max(1, Math.min(99, Math.round(value)));
}
export function validateLineup(playerIds: string[], positions: PlayerPosition[]): boolean {
  return playerIds.length === 5 && new Set(playerIds).size === 5 &&
    positions.length === 5 && positions.filter((p) => p === 'GK').length === 1;
}
export function ratingFromAttributes(a: PlayerAttributes): number {
  const values = [a.pace, a.shooting, a.passing, a.dribbling, a.defending, a.physicality, a.stamina];
  if (values.some((v) => !Number.isFinite(v) || v < 1 || v > 99)) throw new Error('Invalid player attribute');
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}
