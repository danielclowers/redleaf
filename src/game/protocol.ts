import type { Action, GameState } from './engine';

export interface Player { id: string; name: string; admin: boolean }
export interface Snapshot {
  state: GameState;
  workerBonus: number;
  revision: number;
  sessionId: string | null;
  sequence: number;
  serverTime: number;
  activeUntil: number;
  player: Player;
}
export interface SyncRequest {
  sessionId: string;
  revision: number;
  sequence: number;
  actions: Action[];
  pause?: boolean;
}
export interface AcquireRequest { sessionId: string; takeover: boolean; revision: number }
export interface SyncResponse { snapshot: Snapshot; messages: string[] }
