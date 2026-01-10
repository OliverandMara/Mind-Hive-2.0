/**
 * HIVE 2.0 Storage Layer
 *
 * File-based persistence for HIVE entities.
 * Uses JSON files stored in HIVE_DATA_DIR.
 */

import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import type {
  Entity,
  Tier,
  EntityType,
  HiveStore,
  PendingConfirmation,
} from './types.js';
import { textSimilarity, now } from './utils.js';

interface StoreData {
  entities: Record<string, Entity>;
  confirmations: Record<string, PendingConfirmation>;
  metadata: {
    version: string;
    lastModified: string;
    entityCount: number;
  };
}

export class FileStore implements HiveStore {
  private dataDir: string;
  private dataFile: string;
  private backupDir: string;
  private data: StoreData;
  private loaded: boolean = false;
  private dirty: boolean = false;
  private flushTimeout: NodeJS.Timeout | null = null;

  constructor(dataDir?: string) {
    this.dataDir = dataDir || process.env.HIVE_DATA_DIR || './data';
    this.dataFile = join(this.dataDir, 'hive.json');
    this.backupDir = join(this.dataDir, 'backups');
    this.data = this.createEmptyStore();
  }

  private createEmptyStore(): StoreData {
    return {
      entities: {},
      confirmations: {},
      metadata: {
        version: '2.0.0',
        lastModified: now(),
        entityCount: 0,
      },
    };
  }

  /**
   * Initialize the store and load data
   */
  async initialize(): Promise<void> {
    if (this.loaded) return;

    // Ensure directories exist
    await this.ensureDirectories();

    // Load existing data if present
    if (existsSync(this.dataFile)) {
      try {
        const content = await readFile(this.dataFile, 'utf-8');
        this.data = JSON.parse(content) as StoreData;
      } catch (error) {
        console.error('Failed to load HIVE data, starting fresh:', error);
        this.data = this.createEmptyStore();
      }
    }

    this.loaded = true;
  }

  private async ensureDirectories(): Promise<void> {
    if (!existsSync(this.dataDir)) {
      await mkdir(this.dataDir, { recursive: true });
    }
    if (!existsSync(this.backupDir)) {
      await mkdir(this.backupDir, { recursive: true });
    }
  }

  /**
   * Schedule a flush to disk (debounced)
   */
  private scheduleFlush(): void {
    this.dirty = true;
    if (this.flushTimeout) {
      clearTimeout(this.flushTimeout);
    }
    this.flushTimeout = setTimeout(() => {
      this.flush().catch(console.error);
    }, 1000);
  }

  /**
   * Write data to disk immediately
   */
  async flush(): Promise<void> {
    if (!this.dirty) return;

    await this.ensureDirectories();

    this.data.metadata.lastModified = now();
    this.data.metadata.entityCount = Object.keys(this.data.entities).length;

    const content = JSON.stringify(this.data, null, 2);
    await writeFile(this.dataFile, content, 'utf-8');
    this.dirty = false;

    if (this.flushTimeout) {
      clearTimeout(this.flushTimeout);
      this.flushTimeout = null;
    }
  }

  // ============================================================================
  // Entity Operations
  // ============================================================================

  async getEntity(id: string): Promise<Entity | null> {
    await this.initialize();
    return this.data.entities[id] || null;
  }

  async getAllEntities(): Promise<Entity[]> {
    await this.initialize();
    return Object.values(this.data.entities);
  }

  async getEntitiesByTier(tier: Tier): Promise<Entity[]> {
    await this.initialize();
    return Object.values(this.data.entities).filter(e => e.tier === tier);
  }

  async getEntitiesByType(type: EntityType): Promise<Entity[]> {
    await this.initialize();
    return Object.values(this.data.entities).filter(e => e.type === type);
  }

  async saveEntity(entity: Entity): Promise<void> {
    await this.initialize();
    this.data.entities[entity.id] = entity;
    this.scheduleFlush();
  }

  async deleteEntity(id: string): Promise<void> {
    await this.initialize();
    delete this.data.entities[id];
    this.scheduleFlush();
  }

  // ============================================================================
  // Search
  // ============================================================================

  async searchEntities(query: string, tiers?: Tier[]): Promise<Entity[]> {
    await this.initialize();

    const entities = Object.values(this.data.entities);
    const tiersToSearch = tiers || [1, 2, 3, 4];

    const results: { entity: Entity; score: number }[] = [];

    for (const entity of entities) {
      if (!tiersToSearch.includes(entity.tier)) continue;

      // Calculate relevance score
      let score = 0;

      // Name match (high weight)
      score += textSimilarity(entity.name, query) * 3;

      // Content match
      score += textSimilarity(entity.content, query) * 2;

      // Tag match (for T3/T4)
      if (entity.tags) {
        for (const tag of entity.tags) {
          if (tag.toLowerCase().includes(query.toLowerCase())) {
            score += 1;
          }
        }
      }

      // Trigger phrase match
      if (entity.triggerPhrases) {
        for (const phrase of entity.triggerPhrases) {
          if (phrase.toLowerCase().includes(query.toLowerCase())) {
            score += 1.5;
          }
        }
      }

      if (score > 0) {
        results.push({ entity, score });
      }
    }

    // Sort by score descending
    results.sort((a, b) => b.score - a.score);

    return results.map(r => r.entity);
  }

  // ============================================================================
  // Confirmations
  // ============================================================================

  async getPendingConfirmation(token: string): Promise<PendingConfirmation | null> {
    await this.initialize();
    return this.data.confirmations[token] || null;
  }

  async savePendingConfirmation(confirmation: PendingConfirmation): Promise<void> {
    await this.initialize();
    this.data.confirmations[confirmation.token] = confirmation;
    this.scheduleFlush();
  }

  async deletePendingConfirmation(token: string): Promise<void> {
    await this.initialize();
    delete this.data.confirmations[token];
    this.scheduleFlush();
  }

  // ============================================================================
  // Backup
  // ============================================================================

  async createBackup(entityId: string): Promise<string> {
    await this.initialize();

    const entity = this.data.entities[entityId];
    if (!entity) {
      throw new Error(`Entity ${entityId} not found`);
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = join(this.backupDir, `${entityId}-${timestamp}.json`);

    await mkdir(dirname(backupFile), { recursive: true });
    await writeFile(backupFile, JSON.stringify(entity, null, 2), 'utf-8');

    return backupFile;
  }

  // ============================================================================
  // Utilities
  // ============================================================================

  getDataDir(): string {
    return this.dataDir;
  }

  async getStats(): Promise<{
    entityCount: number;
    byTier: Record<Tier, number>;
    byType: Record<EntityType, number>;
    lastModified: string;
  }> {
    await this.initialize();

    const byTier: Record<Tier, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    const byType: Record<EntityType, number> = {
      identity: 0,
      observation: 0,
      project: 0,
      relation: 0,
    };

    for (const entity of Object.values(this.data.entities)) {
      byTier[entity.tier]++;
      byType[entity.type]++;
    }

    return {
      entityCount: this.data.metadata.entityCount,
      byTier,
      byType,
      lastModified: this.data.metadata.lastModified,
    };
  }
}

// Singleton instance factory
let storeInstance: FileStore | null = null;

export function getStore(dataDir?: string): FileStore {
  if (!storeInstance || (dataDir && storeInstance.getDataDir() !== dataDir)) {
    storeInstance = new FileStore(dataDir);
  }
  return storeInstance;
}

export function resetStore(): void {
  storeInstance = null;
}
