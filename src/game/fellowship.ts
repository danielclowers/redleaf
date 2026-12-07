import type { Amounts, Building, Job, Milestone, Resource } from './content';
import type { SyncRequest, SyncResponse } from './protocol';

export interface Member {
  id: string; name: string; presence: 'online' | 'away' | 'offline';
  lastSeen: number; task: Resource | null; population: number;
}
export interface Project {
  id: number; name: string; description: string; required: Partial<Amounts>;
  supplied: Partial<Amounts>; revision: number; completedAt: number | null;
}
export interface Fellowship {
  serverTime: number; workerBonus: number; members: Member[]; projects: Project[];
  messages: { id: number; name: string; text: string; at: number }[];
  events: { id: number; name: string; kind: string; detail: string; at: number }[];
  contributions: { name: string; projectId: number; resource: Resource; amount: number; at: number }[];
}
export interface Visit {
  name: string; population: number; buildings: Record<Building, number>;
  workers: Record<Job, number>; production: Amounts; milestones: Milestone[];
  task: Resource | null; asOf: number;
}
export interface ContributionIntent {
  commandId: string; projectId: number; resource: Resource; upTo: number; keepFood: boolean;
}
export type ContributionRequest = ContributionIntent & Pick<SyncRequest, 'sessionId' | 'revision' | 'sequence'>;
export interface ContributionResponse extends SyncResponse { accepted: number; completed: boolean }
