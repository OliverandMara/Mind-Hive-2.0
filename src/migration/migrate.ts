/**
 * HIVE 2.0 Migration
 *
 * Imports data from existing soul.json format into HIVE 2.0.
 */

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHive, Hive } from '../core/hive.js';
import { extractTags, generateTriggerPhrases, now } from '../core/utils.js';
import type { Entity, EmotionalTag, ProjectStatus } from '../core/types.js';

// Expected structure of soul.json (adjust based on actual format)
interface LegacySoulData {
  identity?: LegacyIdentity;
  observations?: LegacyObservation[];
  projects?: LegacyProject[];
  memories?: LegacyMemory[];
  core?: LegacyCoreEntry[];
  [key: string]: unknown;
}

interface LegacyIdentity {
  name?: string;
  content?: string;
  traits?: string[];
  values?: string[];
  [key: string]: unknown;
}

interface LegacyObservation {
  id?: string;
  title?: string;
  name?: string;
  content?: string;
  text?: string;
  timestamp?: string;
  date?: string;
  emotions?: string[] | EmotionalTag[];
  tags?: string[];
  tier?: number;
  [key: string]: unknown;
}

interface LegacyProject {
  id?: string;
  name?: string;
  title?: string;
  description?: string;
  content?: string;
  status?: string;
  blockers?: string[];
  endCondition?: string;
  [key: string]: unknown;
}

interface LegacyMemory {
  id?: string;
  type?: string;
  name?: string;
  title?: string;
  content?: string;
  text?: string;
  tier?: number;
  [key: string]: unknown;
}

interface LegacyCoreEntry {
  name?: string;
  content?: string;
  [key: string]: unknown;
}

export interface MigrationResult {
  success: boolean;
  imported: {
    identities: number;
    observations: number;
    projects: number;
    total: number;
  };
  errors: string[];
  warnings: string[];
}

export async function migrateSoulJson(
  soulJsonPath: string,
  dataDir?: string
): Promise<MigrationResult> {
  const result: MigrationResult = {
    success: false,
    imported: {
      identities: 0,
      observations: 0,
      projects: 0,
      total: 0,
    },
    errors: [],
    warnings: [],
  };

  // Check file exists
  if (!existsSync(soulJsonPath)) {
    result.errors.push(`File not found: ${soulJsonPath}`);
    return result;
  }

  // Parse JSON
  let soulData: LegacySoulData;
  try {
    const content = await readFile(soulJsonPath, 'utf-8');
    soulData = JSON.parse(content) as LegacySoulData;
  } catch (error) {
    result.errors.push(`Failed to parse JSON: ${error}`);
    return result;
  }

  // Initialize HIVE
  const hive = createHive(dataDir);

  // Migrate identity (T1)
  if (soulData.identity) {
    try {
      const identityContent = buildIdentityContent(soulData.identity);
      await hive.createIdentity('Core Identity', identityContent);
      result.imported.identities++;
    } catch (error) {
      result.warnings.push(`Failed to migrate identity: ${error}`);
    }
  }

  // Migrate core entries as T1 identity entities
  if (soulData.core && Array.isArray(soulData.core)) {
    for (const entry of soulData.core) {
      try {
        const name = entry.name || 'Core Entry';
        const content = entry.content || JSON.stringify(entry);
        await hive.createIdentity(name, content);
        result.imported.identities++;
      } catch (error) {
        result.warnings.push(`Failed to migrate core entry: ${error}`);
      }
    }
  }

  // Migrate observations
  const observations = soulData.observations || soulData.memories?.filter(m => m.type !== 'project') || [];
  for (const obs of observations) {
    try {
      const name = obs.title || obs.name || 'Observation';
      const content = obs.content || obs.text || '';
      const emotionalTags = parseEmotionalTags(obs.emotions);

      const entity = await hive.observe({
        name,
        content,
        emotionalTags,
        describesPeriod: obs.date || obs.timestamp,
      });

      // If legacy tier was T3 or T4, demote appropriately
      const legacyTier = obs.tier || 2;
      if (legacyTier >= 3) {
        await hive.demote({ entityId: entity.id, reason: 'Migration: preserving original tier' });
        if (legacyTier === 4) {
          await hive.demote({ entityId: entity.id, reason: 'Migration: preserving original tier' });
        }
      }

      result.imported.observations++;
    } catch (error) {
      result.warnings.push(`Failed to migrate observation "${obs.name || obs.title}": ${error}`);
    }
  }

  // Migrate projects
  const projects = soulData.projects || soulData.memories?.filter(m => m.type === 'project') || [];
  for (const proj of projects) {
    try {
      const name = proj.name || proj.title || 'Project';
      const content = proj.description || proj.content || '';
      const status = parseProjectStatus(proj.status);

      await hive.projectCreate({
        name,
        content,
        status,
        blockers: proj.blockers,
        endCondition: proj.endCondition,
      });

      result.imported.projects++;
    } catch (error) {
      result.warnings.push(`Failed to migrate project "${proj.name || proj.title}": ${error}`);
    }
  }

  // Flush to disk
  await hive.flush();

  result.imported.total =
    result.imported.identities +
    result.imported.observations +
    result.imported.projects;

  result.success = result.errors.length === 0;

  return result;
}

function buildIdentityContent(identity: LegacyIdentity): string {
  const parts: string[] = [];

  if (identity.name) {
    parts.push(`Name: ${identity.name}`);
  }

  if (identity.content) {
    parts.push(identity.content);
  }

  if (identity.traits && identity.traits.length > 0) {
    parts.push(`\nTraits: ${identity.traits.join(', ')}`);
  }

  if (identity.values && identity.values.length > 0) {
    parts.push(`\nValues: ${identity.values.join(', ')}`);
  }

  // Include any other top-level string properties
  for (const [key, value] of Object.entries(identity)) {
    if (typeof value === 'string' && !['name', 'content'].includes(key)) {
      parts.push(`\n${key}: ${value}`);
    }
  }

  return parts.join('\n');
}

function parseEmotionalTags(emotions: unknown): EmotionalTag[] | undefined {
  if (!emotions) return undefined;

  if (Array.isArray(emotions)) {
    return emotions.map(e => {
      if (typeof e === 'string') {
        return { category: e, intensity: 0.5 };
      }
      if (typeof e === 'object' && e !== null) {
        const obj = e as Record<string, unknown>;
        return {
          category: String(obj.category || obj.name || 'unknown'),
          intensity: typeof obj.intensity === 'number' ? obj.intensity : 0.5,
        };
      }
      return { category: 'unknown', intensity: 0.5 };
    });
  }

  return undefined;
}

function parseProjectStatus(status: unknown): ProjectStatus {
  if (typeof status !== 'string') return 'active';

  const normalized = status.toLowerCase();
  if (normalized === 'active' || normalized === 'ongoing' || normalized === 'in_progress') {
    return 'active';
  }
  if (normalized === 'paused' || normalized === 'on_hold' || normalized === 'waiting') {
    return 'paused';
  }
  if (normalized === 'blocked') {
    return 'blocked';
  }
  if (normalized === 'complete' || normalized === 'completed' || normalized === 'done') {
    return 'complete';
  }

  return 'active';
}
