import type { QueryFilter, QuerySnapshot } from '../contracts';
import type { Configuration } from '../datasets/configuration';
import type { PrebuiltManifest } from './prebuiltReplay';

export type ActivityCommand =
  | { kind: 'open'; manifest: PrebuiltManifest; scenario: 'policy' | 'baseline'; config: Configuration }
  | { kind: 'query'; filter: QueryFilter; queryId: string; rows: boolean }
  | { kind: 'scores'; filter: QueryFilter; selected: string[]; time: number };

export interface ActivityMeta {
  bounds: [number, number, number, number] | null;
  coverage: Record<string,string>;
  energies: QueryFilter['energies'];
}
export type ActivityReply = ActivityMeta | QuerySnapshot | Map<string, number>;
