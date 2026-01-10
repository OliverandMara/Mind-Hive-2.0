/**
 * HIVE 2.0 Core
 *
 * The main HIVE class implementing all memory functions.
 * This is the single source of truth for all HIVE operations.
 */

import type {
  Entity,
  IdentityEntity,
  ObservationEntity,
  ProjectEntity,
  RelationEntity,
  Tier,
  EntityType,
  EmotionalTag,
  Relation,
  RelationType,
  ProjectStatus,
  WakeResult,
  ObserveParams,
  ProjectCreateParams,
  ProjectUpdateParams,
  SearchParams,
  RecallParams,
  DemoteParams,
  PromoteParams,
  RelateParams,
  UpdateParams,
  ModifyCoreParams,
  DeleteParams,
  ReflectParams,
  StatsResult,
  PendingConfirmation,
} from './types.js';
import { FileStore, getStore } from './store.js';
import {
  generateId,
  now,
  extractTags,
  generateTriggerPhrases,
  generateConfirmationToken,
  isTokenExpired,
  createExpiration,
  deepClone,
} from './utils.js';

export class Hive {
  private store: FileStore;

  constructor(dataDir?: string) {
    this.store = getStore(dataDir);
  }

  // ============================================================================
  // hive_wake
  // ============================================================================

  /**
   * Wake the HIVE - loads ALL T1 and T2 entities.
   * No filtering by pinned status. If it's T1, it loads.
   */
  async wake(sessionId: string): Promise<WakeResult> {
    const t1Entities = await this.store.getEntitiesByTier(1);
    const t2Entities = await this.store.getEntitiesByTier(2);

    // Update last accessed for all loaded entities
    const timestamp = now();
    for (const entity of [...t1Entities, ...t2Entities]) {
      entity.lastAccessed = timestamp;
      await this.store.saveEntity(entity);
    }

    return {
      sessionId,
      t1Entities,
      t2Entities,
      totalLoaded: t1Entities.length + t2Entities.length,
      timestamp,
    };
  }

  // ============================================================================
  // hive_observe
  // ============================================================================

  /**
   * Record a new observation.
   * Default tier: T2
   */
  async observe(params: ObserveParams): Promise<ObservationEntity> {
    const timestamp = now();

    const observation: ObservationEntity = {
      id: generateId(),
      type: 'observation',
      name: params.name,
      content: params.content,
      tier: 2, // Default tier
      createdAt: timestamp,
      lastAccessed: timestamp,
      version: 1,
      emotionalTags: params.emotionalTags,
      describesPeriod: params.describesPeriod,
    };

    // Create relations if specified
    if (params.relatedTo && params.relatedTo.length > 0) {
      observation.relations = params.relatedTo.map(targetId => ({
        targetId,
        type: 'relates_to' as RelationType,
        strength: 0.5,
      }));
    }

    await this.store.saveEntity(observation);
    return observation;
  }

  // ============================================================================
  // hive_project_create
  // ============================================================================

  /**
   * Create a new project entity.
   * Projects track ongoing state, separate from observations.
   */
  async projectCreate(params: ProjectCreateParams): Promise<ProjectEntity> {
    const timestamp = now();

    const project: ProjectEntity = {
      id: generateId(),
      type: 'project',
      name: params.name,
      content: params.content,
      tier: 2, // Default tier for active projects
      createdAt: timestamp,
      lastAccessed: timestamp,
      lastUpdated: timestamp,
      version: 1,
      status: params.status,
      blockers: params.blockers,
      endCondition: params.endCondition,
    };

    await this.store.saveEntity(project);
    return project;
  }

  // ============================================================================
  // hive_project_update
  // ============================================================================

  /**
   * Update an existing project.
   * Automatically tracks lastUpdated.
   */
  async projectUpdate(params: ProjectUpdateParams): Promise<ProjectEntity> {
    const entity = await this.store.getEntity(params.projectId);

    if (!entity) {
      throw new Error(`Project ${params.projectId} not found`);
    }

    if (entity.type !== 'project') {
      throw new Error(`Entity ${params.projectId} is not a project`);
    }

    const project = entity as ProjectEntity;
    const timestamp = now();

    // Apply changes
    if (params.changes.content !== undefined) {
      project.content = params.changes.content;
    }
    if (params.changes.status !== undefined) {
      project.status = params.changes.status;
    }
    if (params.changes.blockers !== undefined) {
      project.blockers = params.changes.blockers;
    }
    if (params.changes.endCondition !== undefined) {
      project.endCondition = params.changes.endCondition;
    }

    project.lastUpdated = timestamp;
    project.lastAccessed = timestamp;
    project.version++;

    await this.store.saveEntity(project);
    return project;
  }

  // ============================================================================
  // hive_search
  // ============================================================================

  /**
   * Search entities by content across specified tiers.
   */
  async search(params: SearchParams): Promise<Entity[]> {
    const results = await this.store.searchEntities(
      params.query,
      params.tiers
    );

    const limit = params.limit || 20;
    const limited = results.slice(0, limit);

    // Update last accessed
    const timestamp = now();
    for (const entity of limited) {
      entity.lastAccessed = timestamp;
      await this.store.saveEntity(entity);
    }

    return limited;
  }

  // ============================================================================
  // hive_recall
  // ============================================================================

  /**
   * Targeted retrieval by name or ID.
   * Optionally includes related entities.
   */
  async recall(params: RecallParams): Promise<Entity[]> {
    const results: Entity[] = [];
    const timestamp = now();

    // Try exact ID match first
    const byId = await this.store.getEntity(params.query);
    if (byId) {
      byId.lastAccessed = timestamp;
      await this.store.saveEntity(byId);
      results.push(byId);
    } else {
      // Search by name
      const all = await this.store.getAllEntities();
      const byName = all.filter(e =>
        e.name.toLowerCase().includes(params.query.toLowerCase())
      );

      for (const entity of byName) {
        entity.lastAccessed = timestamp;
        await this.store.saveEntity(entity);
        results.push(entity);
      }
    }

    // Include related entities if requested
    if (params.includeRelated && results.length > 0) {
      const relatedIds = new Set<string>();

      for (const entity of results) {
        if (entity.relations) {
          for (const rel of entity.relations) {
            relatedIds.add(rel.targetId);
          }
        }
      }

      // Remove already included entities
      for (const entity of results) {
        relatedIds.delete(entity.id);
      }

      // Fetch related entities
      for (const id of relatedIds) {
        const related = await this.store.getEntity(id);
        if (related) {
          related.lastAccessed = timestamp;
          await this.store.saveEntity(related);
          results.push(related);
        }
      }
    }

    return results;
  }

  // ============================================================================
  // hive_demote
  // ============================================================================

  /**
   * Move entity down one tier.
   * AUTO-GENERATES tags, trigger phrases, and relationship links.
   * This is critical for making T3/T4 retrievable.
   */
  async demote(params: DemoteParams): Promise<Entity> {
    const entity = await this.store.getEntity(params.entityId);

    if (!entity) {
      throw new Error(`Entity ${params.entityId} not found`);
    }

    if (entity.tier === 4) {
      throw new Error('Cannot demote below T4');
    }

    if (entity.type === 'identity') {
      throw new Error('Cannot demote identity entities');
    }

    // Move down one tier
    entity.tier = (entity.tier + 1) as Tier;
    entity.version++;
    entity.lastAccessed = now();

    // AUTO-GENERATE retrieval metadata on demote
    entity.tags = extractTags(entity.content, entity.name);
    entity.triggerPhrases = generateTriggerPhrases(entity.content, entity.name);

    await this.store.saveEntity(entity);
    return entity;
  }

  // ============================================================================
  // hive_promote
  // ============================================================================

  /**
   * Move entity up one tier.
   * T1 promotion requires confirmation.
   */
  async promote(params: PromoteParams): Promise<Entity | PendingConfirmation> {
    const entity = await this.store.getEntity(params.entityId);

    if (!entity) {
      throw new Error(`Entity ${params.entityId} not found`);
    }

    if (entity.tier === 1) {
      throw new Error('Already at T1');
    }

    // T1 promotion requires confirmation
    if (entity.tier === 2) {
      const confirmation: PendingConfirmation = {
        token: generateConfirmationToken(),
        action: 'promote_t1',
        entityId: entity.id,
        details: {
          currentTier: entity.tier,
          targetTier: 1,
          reason: params.reason,
          entityName: entity.name,
        },
        expiresAt: createExpiration(),
        createdAt: now(),
      };

      await this.store.savePendingConfirmation(confirmation);
      return confirmation;
    }

    // Non-T1 promotion proceeds immediately
    entity.tier = (entity.tier - 1) as Tier;
    entity.version++;
    entity.lastAccessed = now();

    await this.store.saveEntity(entity);
    return entity;
  }

  /**
   * Confirm a pending T1 promotion.
   */
  async confirmPromotion(token: string): Promise<Entity> {
    const confirmation = await this.store.getPendingConfirmation(token);

    if (!confirmation) {
      throw new Error('Confirmation not found or expired');
    }

    if (confirmation.action !== 'promote_t1') {
      throw new Error('Invalid confirmation type');
    }

    if (isTokenExpired(confirmation.expiresAt)) {
      await this.store.deletePendingConfirmation(token);
      throw new Error('Confirmation expired');
    }

    const entity = await this.store.getEntity(confirmation.entityId);
    if (!entity) {
      throw new Error('Entity no longer exists');
    }

    // Promote to T1
    entity.tier = 1;
    entity.version++;
    entity.lastAccessed = now();

    await this.store.saveEntity(entity);
    await this.store.deletePendingConfirmation(token);

    return entity;
  }

  // ============================================================================
  // hive_relate
  // ============================================================================

  /**
   * Create or strengthen connection between entities.
   */
  async relate(params: RelateParams): Promise<Entity> {
    const source = await this.store.getEntity(params.sourceId);
    const target = await this.store.getEntity(params.targetId);

    if (!source) {
      throw new Error(`Source entity ${params.sourceId} not found`);
    }
    if (!target) {
      throw new Error(`Target entity ${params.targetId} not found`);
    }

    const strength = params.strength ?? 0.5;

    // Initialize relations array if needed
    if (!source.relations) {
      source.relations = [];
    }

    // Check for existing relation
    const existing = source.relations.find(r => r.targetId === params.targetId);

    if (existing) {
      // Strengthen existing relation
      existing.type = params.type;
      existing.strength = Math.min(1, existing.strength + strength * 0.2);
    } else {
      // Create new relation
      source.relations.push({
        targetId: params.targetId,
        type: params.type,
        strength,
      });
    }

    source.version++;
    source.lastAccessed = now();

    await this.store.saveEntity(source);
    return source;
  }

  // ============================================================================
  // hive_update
  // ============================================================================

  /**
   * Modify non-T1 entities.
   * Uses optimistic locking via expectedVersion.
   */
  async update(params: UpdateParams): Promise<Entity> {
    const entity = await this.store.getEntity(params.entityId);

    if (!entity) {
      throw new Error(`Entity ${params.entityId} not found`);
    }

    if (entity.tier === 1) {
      throw new Error('Use hive_modify_core for T1 entities');
    }

    if (entity.version !== params.expectedVersion) {
      throw new Error(
        `Version mismatch: expected ${params.expectedVersion}, found ${entity.version}`
      );
    }

    // Apply changes
    if (params.changes.name !== undefined) {
      entity.name = params.changes.name;
    }
    if (params.changes.content !== undefined) {
      entity.content = params.changes.content;
    }
    if (params.changes.emotionalTags !== undefined) {
      entity.emotionalTags = params.changes.emotionalTags;
    }

    entity.version++;
    entity.lastAccessed = now();

    await this.store.saveEntity(entity);
    return entity;
  }

  // ============================================================================
  // hive_modify_core
  // ============================================================================

  /**
   * Modify T1 entities.
   * Requires confirmation and creates backup.
   */
  async modifyCore(params: ModifyCoreParams): Promise<Entity | PendingConfirmation> {
    const entity = await this.store.getEntity(params.entityId);

    if (!entity) {
      throw new Error(`Entity ${params.entityId} not found`);
    }

    if (entity.tier !== 1) {
      throw new Error('Entity is not T1');
    }

    // If no confirmation token, create pending confirmation
    if (!params.confirmationToken) {
      const confirmation: PendingConfirmation = {
        token: generateConfirmationToken(),
        action: 'modify_core',
        entityId: entity.id,
        details: {
          changes: params.changes,
          reason: params.reason,
          entityName: entity.name,
          currentContent: entity.content,
        },
        expiresAt: createExpiration(),
        createdAt: now(),
      };

      await this.store.savePendingConfirmation(confirmation);
      return confirmation;
    }

    // Verify confirmation token
    const confirmation = await this.store.getPendingConfirmation(params.confirmationToken);

    if (!confirmation) {
      throw new Error('Confirmation not found');
    }

    if (confirmation.action !== 'modify_core' || confirmation.entityId !== params.entityId) {
      throw new Error('Invalid confirmation');
    }

    if (isTokenExpired(confirmation.expiresAt)) {
      await this.store.deletePendingConfirmation(params.confirmationToken);
      throw new Error('Confirmation expired');
    }

    // Create backup before modification
    await this.store.createBackup(entity.id);

    // Apply changes
    if (params.changes.name !== undefined) {
      entity.name = params.changes.name;
    }
    if (params.changes.content !== undefined) {
      entity.content = params.changes.content;
    }

    entity.version++;
    entity.lastAccessed = now();

    await this.store.saveEntity(entity);
    await this.store.deletePendingConfirmation(params.confirmationToken);

    return entity;
  }

  // ============================================================================
  // hive_delete
  // ============================================================================

  /**
   * Remove an entity.
   * Requires confirmation.
   */
  async delete(params: DeleteParams): Promise<{ deleted: boolean; entityId: string } | PendingConfirmation> {
    const entity = await this.store.getEntity(params.entityId);

    if (!entity) {
      throw new Error(`Entity ${params.entityId} not found`);
    }

    // If no confirmation token, create pending confirmation
    if (!params.confirmationToken) {
      const confirmation: PendingConfirmation = {
        token: generateConfirmationToken(),
        action: 'delete',
        entityId: entity.id,
        details: {
          entityName: entity.name,
          entityType: entity.type,
          tier: entity.tier,
        },
        expiresAt: createExpiration(),
        createdAt: now(),
      };

      await this.store.savePendingConfirmation(confirmation);
      return confirmation;
    }

    // Verify confirmation token
    const confirmation = await this.store.getPendingConfirmation(params.confirmationToken);

    if (!confirmation) {
      throw new Error('Confirmation not found');
    }

    if (confirmation.action !== 'delete' || confirmation.entityId !== params.entityId) {
      throw new Error('Invalid confirmation');
    }

    if (isTokenExpired(confirmation.expiresAt)) {
      await this.store.deletePendingConfirmation(params.confirmationToken);
      throw new Error('Confirmation expired');
    }

    // Create backup before deletion
    await this.store.createBackup(entity.id);

    await this.store.deleteEntity(params.entityId);
    await this.store.deletePendingConfirmation(params.confirmationToken);

    return { deleted: true, entityId: params.entityId };
  }

  // ============================================================================
  // hive_reflect
  // ============================================================================

  /**
   * Analyze observations for patterns.
   * Optional, for periodic maintenance.
   */
  async reflect(params: ReflectParams = {}): Promise<{
    patterns: string[];
    suggestions: string[];
    observationCount: number;
    timeWindow: string;
  }> {
    const timeWindowDays = params.timeWindowDays || 30;
    const minObservations = params.minObservations || 3;

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - timeWindowDays);
    const cutoffStr = cutoff.toISOString();

    // Get observations within time window
    const allObservations = await this.store.getEntitiesByType('observation');
    const recentObservations = allObservations.filter(
      e => e.createdAt >= cutoffStr
    ) as ObservationEntity[];

    // Filter by focus terms if provided
    let filtered = recentObservations;
    if (params.focusTerms && params.focusTerms.length > 0) {
      filtered = recentObservations.filter(obs =>
        params.focusTerms!.some(term =>
          obs.content.toLowerCase().includes(term.toLowerCase()) ||
          obs.name.toLowerCase().includes(term.toLowerCase())
        )
      );
    }

    if (filtered.length < minObservations) {
      return {
        patterns: [],
        suggestions: ['Not enough observations for meaningful analysis'],
        observationCount: filtered.length,
        timeWindow: `${timeWindowDays} days`,
      };
    }

    // Analyze patterns (simple word frequency analysis)
    const wordCounts = new Map<string, number>();
    const emotionCounts = new Map<string, number>();

    for (const obs of filtered) {
      // Count significant words
      const words = obs.content.toLowerCase().split(/\s+/);
      for (const word of words) {
        if (word.length > 4) {
          wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
        }
      }

      // Count emotional tags
      if (obs.emotionalTags) {
        for (const tag of obs.emotionalTags) {
          emotionCounts.set(tag.category, (emotionCounts.get(tag.category) || 0) + 1);
        }
      }
    }

    // Find recurring themes
    const patterns: string[] = [];
    const sortedWords = [...wordCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    for (const [word, count] of sortedWords) {
      if (count >= 3) {
        patterns.push(`"${word}" appears ${count} times`);
      }
    }

    // Emotional patterns
    const sortedEmotions = [...emotionCounts.entries()]
      .sort((a, b) => b[1] - a[1]);

    for (const [emotion, count] of sortedEmotions.slice(0, 3)) {
      patterns.push(`${emotion}: ${count} occurrences`);
    }

    // Generate suggestions
    const suggestions: string[] = [];

    if (filtered.length > 10) {
      suggestions.push('Consider demoting older observations to T3');
    }

    const t2Count = filtered.filter(e => e.tier === 2).length;
    if (t2Count > 15) {
      suggestions.push(`${t2Count} observations in T2 - review for demotion`);
    }

    return {
      patterns,
      suggestions,
      observationCount: filtered.length,
      timeWindow: `${timeWindowDays} days`,
    };
  }

  // ============================================================================
  // hive_stats
  // ============================================================================

  /**
   * Returns entity counts, health, and recent activity.
   */
  async stats(): Promise<StatsResult> {
    const storeStats = await this.store.getStats();
    const allEntities = await this.store.getAllEntities();

    // Calculate recent activity
    const oneDayAgo = new Date();
    oneDayAgo.setDate(oneDayAgo.getDate() - 1);
    const oneDayAgoStr = oneDayAgo.toISOString();

    let created = 0;
    let updated = 0;
    let accessed = 0;
    let totalStaleness = 0;
    let orphanedRelations = 0;

    const entityIds = new Set(allEntities.map(e => e.id));

    for (const entity of allEntities) {
      if (entity.createdAt >= oneDayAgoStr) created++;
      if (entity.lastAccessed >= oneDayAgoStr) accessed++;

      // Check for project updates
      if (entity.type === 'project') {
        const project = entity as ProjectEntity;
        if (project.lastUpdated >= oneDayAgoStr) updated++;
      }

      // Calculate staleness
      const lastAccessed = new Date(entity.lastAccessed);
      const daysSinceAccess = (Date.now() - lastAccessed.getTime()) / (1000 * 60 * 60 * 24);
      totalStaleness += daysSinceAccess;

      // Check for orphaned relations
      if (entity.relations) {
        for (const rel of entity.relations) {
          if (!entityIds.has(rel.targetId)) {
            orphanedRelations++;
          }
        }
      }
    }

    const avgStaleness = allEntities.length > 0
      ? totalStaleness / allEntities.length
      : 0;

    return {
      totalEntities: storeStats.entityCount,
      byTier: storeStats.byTier,
      byType: storeStats.byType,
      recentActivity: {
        created,
        updated,
        accessed,
      },
      health: {
        t1Count: storeStats.byTier[1],
        orphanedRelations,
        staleness: Math.round(avgStaleness * 10) / 10,
      },
    };
  }

  // ============================================================================
  // Direct Entity Creation (for migration)
  // ============================================================================

  /**
   * Create an identity entity directly (for migration).
   */
  async createIdentity(name: string, content: string): Promise<IdentityEntity> {
    const timestamp = now();

    const identity: IdentityEntity = {
      id: generateId(),
      type: 'identity',
      name,
      content,
      tier: 1,
      createdAt: timestamp,
      lastAccessed: timestamp,
      version: 1,
    };

    await this.store.saveEntity(identity);
    return identity;
  }

  /**
   * Flush pending changes to disk.
   */
  async flush(): Promise<void> {
    await this.store.flush();
  }

  /**
   * Get an entity by ID (for debugging/migration).
   */
  async getEntity(id: string): Promise<Entity | null> {
    return this.store.getEntity(id);
  }

  /**
   * Get all entities (for debugging/migration).
   */
  async getAllEntities(): Promise<Entity[]> {
    return this.store.getAllEntities();
  }
}

// Export singleton factory
export function createHive(dataDir?: string): Hive {
  return new Hive(dataDir);
}
