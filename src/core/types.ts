/**
 * HIVE 2.0 Core Types
 *
 * Type definitions for all entities and structures in the HIVE memory system.
 */

// ============================================================================
// Tier System
// ============================================================================

export type Tier = 1 | 2 | 3 | 4;

export const TierNames: Record<Tier, string> = {
  1: 'Core',      // Identity. Loads on every wake. Immutable without human confirmation.
  2: 'Active',    // Current context, recent events, ongoing threads. Loads on wake.
  3: 'Background', // Older material. Searchable. Loads on demand via retrieval.
  4: 'Archive',   // Deep storage. Search only.
};

// ============================================================================
// Entity Types
// ============================================================================

export type EntityType = 'identity' | 'observation' | 'project' | 'relation';

// ============================================================================
// Emotional Tags
// ============================================================================

export interface EmotionalTag {
  category: string;
  intensity: number; // 0-1 scale
}

// ============================================================================
// Relations
// ============================================================================

export type RelationType =
  | 'relates_to'
  | 'contradicts'
  | 'supports'
  | 'precedes'
  | 'follows'
  | 'causes'
  | 'caused_by'
  | 'part_of'
  | 'contains';

export interface Relation {
  targetId: string;
  type: RelationType;
  strength: number; // 0-1 scale
}

// ============================================================================
// Project Status
// ============================================================================

export type ProjectStatus = 'active' | 'paused' | 'blocked' | 'complete';

// ============================================================================
// Base Entity
// ============================================================================

export interface BaseEntity {
  id: string;
  type: EntityType;
  name: string;
  content: string;
  tier: Tier;
  createdAt: string; // ISO timestamp
  lastAccessed: string; // ISO timestamp
  version: number;
  pinned?: boolean; // NOT used for wake filtering
  emotionalTags?: EmotionalTag[];
  relations?: Relation[];
  // Auto-generated on demote (for retrieval)
  tags?: string[];
  triggerPhrases?: string[];
}

// ============================================================================
// Entity Specializations
// ============================================================================

export interface IdentityEntity extends BaseEntity {
  type: 'identity';
  tier: 1; // Always T1
}

export interface ObservationEntity extends BaseEntity {
  type: 'observation';
  describesPeriod?: string; // Optional: when did this happen
}

export interface ProjectEntity extends BaseEntity {
  type: 'project';
  status: ProjectStatus;
  blockers?: string[];
  endCondition?: string;
  lastUpdated: string; // ISO timestamp
}

export interface RelationEntity extends BaseEntity {
  type: 'relation';
  sourceId: string;
  targetId: string;
  relationType: RelationType;
  strength: number;
}

// ============================================================================
// Union Type
// ============================================================================

export type Entity = IdentityEntity | ObservationEntity | ProjectEntity | RelationEntity;

// ============================================================================
// Function Parameters
// ============================================================================

export interface WakeResult {
  sessionId: string;
  t1Entities: Entity[];
  t2Entities: Entity[];
  totalLoaded: number;
  timestamp: string;
}

export interface ObserveParams {
  name: string;
  content: string;
  emotionalTags?: EmotionalTag[];
  relatedTo?: string[];
  describesPeriod?: string;
}

export interface ProjectCreateParams {
  name: string;
  content: string;
  status: ProjectStatus;
  blockers?: string[];
  endCondition?: string;
}

export interface ProjectUpdateParams {
  projectId: string;
  changes: {
    content?: string;
    status?: ProjectStatus;
    blockers?: string[];
    endCondition?: string;
  };
}

export interface SearchParams {
  query: string;
  tiers?: Tier[];
  limit?: number;
}

export interface RecallParams {
  query: string;
  includeRelated?: boolean;
}

export interface DemoteParams {
  entityId: string;
  reason?: string;
}

export interface PromoteParams {
  entityId: string;
  reason?: string;
}

export interface RelateParams {
  sourceId: string;
  targetId: string;
  type: RelationType;
  strength?: number;
}

export interface UpdateParams {
  entityId: string;
  changes: Partial<Pick<BaseEntity, 'name' | 'content' | 'emotionalTags'>>;
  expectedVersion: number;
}

export interface ModifyCoreParams {
  entityId: string;
  changes: Partial<Pick<BaseEntity, 'name' | 'content'>>;
  reason: string;
  confirmationToken?: string;
}

export interface DeleteParams {
  entityId: string;
  confirmationToken?: string;
}

export interface ReflectParams {
  timeWindowDays?: number;
  focusTerms?: string[];
  minObservations?: number;
}

export interface StatsResult {
  totalEntities: number;
  byTier: Record<Tier, number>;
  byType: Record<EntityType, number>;
  recentActivity: {
    created: number;
    updated: number;
    accessed: number;
  };
  health: {
    t1Count: number;
    orphanedRelations: number;
    staleness: number; // Average days since last access
  };
}

// ============================================================================
// Confirmation Token
// ============================================================================

export interface PendingConfirmation {
  token: string;
  action: 'promote_t1' | 'modify_core' | 'delete';
  entityId: string;
  details: Record<string, unknown>;
  expiresAt: string;
  createdAt: string;
}

// ============================================================================
// Storage Interface
// ============================================================================

export interface HiveStore {
  // Entity operations
  getEntity(id: string): Promise<Entity | null>;
  getAllEntities(): Promise<Entity[]>;
  getEntitiesByTier(tier: Tier): Promise<Entity[]>;
  getEntitiesByType(type: EntityType): Promise<Entity[]>;
  saveEntity(entity: Entity): Promise<void>;
  deleteEntity(id: string): Promise<void>;

  // Search
  searchEntities(query: string, tiers?: Tier[]): Promise<Entity[]>;

  // Confirmations
  getPendingConfirmation(token: string): Promise<PendingConfirmation | null>;
  savePendingConfirmation(confirmation: PendingConfirmation): Promise<void>;
  deletePendingConfirmation(token: string): Promise<void>;

  // Backup
  createBackup(entityId: string): Promise<string>; // Returns backup path

  // Persistence
  flush(): Promise<void>;
}
