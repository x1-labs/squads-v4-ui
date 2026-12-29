import type { SavedSquad, SquadConfig } from '../types/squad';
import { isAddress } from './squadPath';

/**
 * Reads the saved squads. The switcher lists them on every page, so one bad entry
 * would break it everywhere: drop a bad address, and clear a bad name.
 */
export function parseSquadConfig(stored: string | null): SquadConfig {
  if (stored) {
    try {
      const { squads, selectedSquad } = JSON.parse(stored);
      return {
        squads: Array.isArray(squads)
          ? squads
              .filter((squad) => isAddress(squad?.address))
              .map((squad) => (typeof squad.name === 'string' ? squad : { ...squad, name: '' }))
          : [],
        selectedSquad: isAddress(selectedSquad) ? selectedSquad : null,
      };
    } catch (e) {
      console.error('Failed to parse squad config:', e);
    }
  }
  return { squads: [], selectedSquad: null };
}

/**
 * Adds a squad, and selects it if none is selected or `select` asks for it. A
 * squad that is already saved is left as it is, so it keeps its name.
 */
export function withSquad(config: SquadConfig, squad: SavedSquad, select = false): SquadConfig {
  const isSaved = config.squads.some((s) => s.address === squad.address);
  return {
    squads: isSaved ? config.squads : [...config.squads, squad],
    selectedSquad: select ? squad.address : (config.selectedSquad ?? squad.address),
  };
}
