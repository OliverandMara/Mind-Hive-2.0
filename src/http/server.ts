#!/usr/bin/env node
/**
 * HIVE 2.0 HTTP API Server
 *
 * RESTful API for dashboard and external integrations.
 * Shares core logic with MCP server.
 */

import express, { Request, Response, NextFunction } from 'express';
import { createHive, Hive } from '../core/hive.js';
import type {
  EmotionalTag,
  ProjectStatus,
  RelationType,
  Tier,
} from '../core/types.js';

const app = express();
app.use(express.json());

// CORS for local development
app.use((req: Request, res: Response, next: NextFunction) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
    return;
  }
  next();
});

// Initialize HIVE
const dataDir = process.env.HIVE_DATA_DIR;
const hive = createHive(dataDir);

// Error handler
function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

// ============================================================================
// Routes
// ============================================================================

// Health check
app.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', version: '2.0.0' });
});

// Wake
app.post('/wake', asyncHandler(async (req: Request, res: Response) => {
  const { sessionId } = req.body;
  if (!sessionId) {
    res.status(400).json({ error: 'sessionId is required' });
    return;
  }
  const result = await hive.wake(sessionId);
  res.json(result);
}));

// Observe
app.post('/observe', asyncHandler(async (req: Request, res: Response) => {
  const { name, content, emotionalTags, relatedTo, describesPeriod } = req.body;
  if (!name || !content) {
    res.status(400).json({ error: 'name and content are required' });
    return;
  }
  const result = await hive.observe({
    name,
    content,
    emotionalTags: emotionalTags as EmotionalTag[] | undefined,
    relatedTo: relatedTo as string[] | undefined,
    describesPeriod: describesPeriod as string | undefined,
  });
  res.json(result);
}));

// Project Create
app.post('/projects', asyncHandler(async (req: Request, res: Response) => {
  const { name, content, status, blockers, endCondition } = req.body;
  if (!name || !content || !status) {
    res.status(400).json({ error: 'name, content, and status are required' });
    return;
  }
  const result = await hive.projectCreate({
    name,
    content,
    status: status as ProjectStatus,
    blockers: blockers as string[] | undefined,
    endCondition: endCondition as string | undefined,
  });
  res.json(result);
}));

// Project Update
app.put('/projects/:projectId', asyncHandler(async (req: Request, res: Response) => {
  const { projectId } = req.params;
  const { changes } = req.body;
  if (!changes) {
    res.status(400).json({ error: 'changes object is required' });
    return;
  }
  const result = await hive.projectUpdate({ projectId, changes });
  res.json(result);
}));

// Search
app.get('/search', asyncHandler(async (req: Request, res: Response) => {
  const query = req.query.q as string;
  const tiers = req.query.tiers
    ? (req.query.tiers as string).split(',').map(Number) as Tier[]
    : undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;

  if (!query) {
    res.status(400).json({ error: 'q (query) is required' });
    return;
  }
  const result = await hive.search({ query, tiers, limit });
  res.json(result);
}));

// Recall
app.get('/recall', asyncHandler(async (req: Request, res: Response) => {
  const query = req.query.q as string;
  const includeRelated = req.query.includeRelated === 'true';

  if (!query) {
    res.status(400).json({ error: 'q (query) is required' });
    return;
  }
  const result = await hive.recall({ query, includeRelated });
  res.json(result);
}));

// Get Entity
app.get('/entities/:entityId', asyncHandler(async (req: Request, res: Response) => {
  const { entityId } = req.params;
  const entity = await hive.getEntity(entityId);
  if (!entity) {
    res.status(404).json({ error: 'Entity not found' });
    return;
  }
  res.json(entity);
}));

// List All Entities
app.get('/entities', asyncHandler(async (req: Request, res: Response) => {
  const tier = req.query.tier ? parseInt(req.query.tier as string, 10) as Tier : undefined;
  const type = req.query.type as string | undefined;

  let entities = await hive.getAllEntities();

  if (tier) {
    entities = entities.filter(e => e.tier === tier);
  }
  if (type) {
    entities = entities.filter(e => e.type === type);
  }

  res.json(entities);
}));

// Demote
app.post('/demote', asyncHandler(async (req: Request, res: Response) => {
  const { entityId, reason } = req.body;
  if (!entityId) {
    res.status(400).json({ error: 'entityId is required' });
    return;
  }
  const result = await hive.demote({ entityId, reason });
  res.json(result);
}));

// Promote
app.post('/promote', asyncHandler(async (req: Request, res: Response) => {
  const { entityId, reason } = req.body;
  if (!entityId) {
    res.status(400).json({ error: 'entityId is required' });
    return;
  }
  const result = await hive.promote({ entityId, reason });
  res.json(result);
}));

// Confirm Promotion
app.post('/promote/confirm', asyncHandler(async (req: Request, res: Response) => {
  const { confirmationToken } = req.body;
  if (!confirmationToken) {
    res.status(400).json({ error: 'confirmationToken is required' });
    return;
  }
  const result = await hive.confirmPromotion(confirmationToken);
  res.json(result);
}));

// Relate
app.post('/relate', asyncHandler(async (req: Request, res: Response) => {
  const { sourceId, targetId, type, strength } = req.body;
  if (!sourceId || !targetId || !type) {
    res.status(400).json({ error: 'sourceId, targetId, and type are required' });
    return;
  }
  const result = await hive.relate({
    sourceId,
    targetId,
    type: type as RelationType,
    strength: strength as number | undefined,
  });
  res.json(result);
}));

// Update
app.put('/entities/:entityId', asyncHandler(async (req: Request, res: Response) => {
  const { entityId } = req.params;
  const { changes, expectedVersion } = req.body;
  if (!changes || expectedVersion === undefined) {
    res.status(400).json({ error: 'changes and expectedVersion are required' });
    return;
  }
  const result = await hive.update({ entityId, changes, expectedVersion });
  res.json(result);
}));

// Modify Core
app.post('/modify-core', asyncHandler(async (req: Request, res: Response) => {
  const { entityId, changes, reason, confirmationToken } = req.body;
  if (!entityId || !changes || !reason) {
    res.status(400).json({ error: 'entityId, changes, and reason are required' });
    return;
  }
  const result = await hive.modifyCore({ entityId, changes, reason, confirmationToken });
  res.json(result);
}));

// Delete
app.delete('/entities/:entityId', asyncHandler(async (req: Request, res: Response) => {
  const { entityId } = req.params;
  const { confirmationToken } = req.body || {};
  const result = await hive.delete({ entityId, confirmationToken });
  res.json(result);
}));

// Reflect
app.post('/reflect', asyncHandler(async (req: Request, res: Response) => {
  const { timeWindowDays, focusTerms, minObservations } = req.body || {};
  const result = await hive.reflect({ timeWindowDays, focusTerms, minObservations });
  res.json(result);
}));

// Stats
app.get('/stats', asyncHandler(async (req: Request, res: Response) => {
  const result = await hive.stats();
  res.json(result);
}));

// ============================================================================
// Error handling
// ============================================================================

app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error('Error:', err.message);
  res.status(500).json({ error: err.message });
});

// ============================================================================
// Start server
// ============================================================================

const PORT = parseInt(process.env.HIVE_HTTP_PORT || '3100', 10);

const server = app.listen(PORT, () => {
  console.log(`HIVE 2.0 HTTP API running on http://localhost:${PORT}`);
  console.log(`Data directory: ${dataDir || './data'}`);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\nShutting down...');
  await hive.flush();
  server.close();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await hive.flush();
  server.close();
  process.exit(0);
});

export { app };
