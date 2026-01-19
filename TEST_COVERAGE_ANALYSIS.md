# Test Coverage Analysis - HIVE 2.0

## Executive Summary

**Current Test Coverage: 0%**

The HIVE 2.0 codebase currently has **no automated tests**. There are no test files, no testing framework configured, and no CI/CD pipelines for test automation. All 2,935 lines of TypeScript code rely solely on compile-time type checking via TypeScript.

This document outlines specific areas where tests should be added, prioritized by risk and impact.

---

## Current State

| Metric | Status |
|--------|--------|
| Test Framework | ❌ None installed |
| Test Files | ❌ 0 files |
| Test Coverage | ❌ 0% |
| CI/CD Testing | ❌ None configured |
| Type Safety | ✅ Strict TypeScript |

### Codebase Breakdown

| Module | Lines | Files | Test Priority |
|--------|-------|-------|---------------|
| Core (`src/core/`) | 1,640 | 5 | **Critical** |
| MCP Server (`src/mcp/`) | 636 | 1 | High |
| HTTP Server (`src/http/`) | 294 | 1 | High |
| Migration (`src/migration/`) | 365 | 2 | Medium |

---

## Recommended Testing Framework Setup

Before writing tests, add the following dependencies:

```json
{
  "devDependencies": {
    "vitest": "^2.0.0",
    "@vitest/coverage-v8": "^2.0.0",
    "supertest": "^6.3.0",
    "@types/supertest": "^2.0.0"
  }
}
```

Add test scripts to `package.json`:

```json
{
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage"
  }
}
```

---

## Priority 1: Core Business Logic (Critical)

### 1.1 Utility Functions (`src/core/utils.ts`)

**Risk**: High - These functions are used throughout the codebase for tag extraction, search scoring, and token management.

**Functions to test**:

| Function | Lines | Test Cases |
|----------|-------|------------|
| `extractTags()` | 27-67 | Empty content, short words, proper nouns, stop words, special characters |
| `generateTriggerPhrases()` | 73-112 | Quoted phrases, markers (important/remember), sentence extraction |
| `textSimilarity()` | 139-168 | Exact match, partial match, no match, empty strings |
| `isStopWord()` | 117-134 | Known stop words, non-stop words, edge cases |
| `isTokenExpired()` | 180-182 | Future dates, past dates, exact boundary |
| `createExpiration()` | 187-191 | Returns future timestamp (15 minutes) |
| `generateConfirmationToken()` | 173-175 | Format validation (`confirm-XXXXXXXX`) |
| `isValidId()` | 203-205 | Valid UUIDs, invalid strings |

**Example Test File** (`src/core/__tests__/utils.test.ts`):

```typescript
import { describe, it, expect } from 'vitest';
import { extractTags, textSimilarity, isTokenExpired } from '../utils.js';

describe('extractTags', () => {
  it('should extract significant words from content', () => {
    const tags = extractTags('The quick brown fox jumps over the lazy dog', 'Test');
    expect(tags).toContain('quick');
    expect(tags).toContain('brown');
    expect(tags).not.toContain('the'); // stop word
  });

  it('should extract proper nouns', () => {
    const tags = extractTags('Meeting with Alice and Bob in Seattle', 'People');
    expect(tags).toContain('alice');
    expect(tags).toContain('bob');
    expect(tags).toContain('seattle');
  });

  it('should include name-based tags', () => {
    const tags = extractTags('Some content', 'Important Meeting');
    expect(tags).toContain('important');
    expect(tags).toContain('meeting');
  });

  it('should handle empty content', () => {
    const tags = extractTags('', 'Test');
    expect(tags).toContain('test');
  });
});

describe('textSimilarity', () => {
  it('should return 1.0 for exact substring match', () => {
    expect(textSimilarity('hello world', 'world')).toBe(1.0);
  });

  it('should return partial score for word matches', () => {
    const score = textSimilarity('the quick brown fox', 'quick fox');
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThanOrEqual(1);
  });

  it('should return 0 for no matches', () => {
    expect(textSimilarity('hello world', 'xyz')).toBe(0);
  });
});

describe('isTokenExpired', () => {
  it('should return false for future timestamps', () => {
    const future = new Date(Date.now() + 60000).toISOString();
    expect(isTokenExpired(future)).toBe(false);
  });

  it('should return true for past timestamps', () => {
    const past = new Date(Date.now() - 60000).toISOString();
    expect(isTokenExpired(past)).toBe(true);
  });
});
```

---

### 1.2 HIVE Core Operations (`src/core/hive.ts`)

**Risk**: Critical - This is the heart of the system with 16+ public methods handling all memory operations.

**Methods to test**:

| Method | Lines | Key Test Cases |
|--------|-------|----------------|
| `wake()` | 63-81 | Loads T1/T2 entities, updates lastAccessed timestamps |
| `observe()` | 91-118 | Creates observation, handles relations, sets default tier |
| `projectCreate()` | 128-148 | Creates project with all fields |
| `projectUpdate()` | 158-192 | Updates project, handles missing project, wrong entity type |
| `search()` | 201-218 | Query matching, tier filtering, result limiting |
| `recall()` | 228-281 | ID lookup, name search, related entity inclusion |
| `demote()` | 292-318 | Tier decrement, tag generation, boundary checks (T4, identity) |
| `promote()` | 328-366 | Tier increment, T1 confirmation requirement, boundary check |
| `confirmPromotion()` | 371-401 | Token validation, expiration, successful promotion |
| `relate()` | 410-449 | New relation, existing relation strengthening |
| `update()` | 459-492 | Optimistic locking, T1 rejection, field updates |
| `modifyCore()` | 502-567 | Confirmation flow, backup creation, T1 validation |
| `delete()` | 577-626 | Confirmation flow, backup creation |
| `reflect()` | 636-734 | Pattern analysis, time window filtering, suggestions |
| `stats()` | 743-804 | Entity counts, health metrics, staleness calculation |

**Critical Test Scenarios**:

```typescript
describe('Hive', () => {
  describe('demote', () => {
    it('should move entity from T2 to T3', async () => {
      const obs = await hive.observe({ name: 'Test', content: 'Content' });
      expect(obs.tier).toBe(2);

      const demoted = await hive.demote({ entityId: obs.id });
      expect(demoted.tier).toBe(3);
      expect(demoted.tags).toBeDefined();
      expect(demoted.triggerPhrases).toBeDefined();
    });

    it('should reject demotion below T4', async () => {
      // Create and demote to T4
      const obs = await hive.observe({ name: 'Test', content: 'Content' });
      await hive.demote({ entityId: obs.id }); // T3
      await hive.demote({ entityId: obs.id }); // T4

      await expect(hive.demote({ entityId: obs.id }))
        .rejects.toThrow('Cannot demote below T4');
    });

    it('should reject demotion of identity entities', async () => {
      const identity = await hive.createIdentity('Core', 'Content');
      await expect(hive.demote({ entityId: identity.id }))
        .rejects.toThrow('Cannot demote identity entities');
    });
  });

  describe('promote', () => {
    it('should require confirmation for T1 promotion', async () => {
      const obs = await hive.observe({ name: 'Test', content: 'Content' });
      const result = await hive.promote({ entityId: obs.id });

      expect(result).toHaveProperty('token');
      expect(result).toHaveProperty('action', 'promote_t1');
    });
  });

  describe('update', () => {
    it('should reject updates to T1 entities', async () => {
      const identity = await hive.createIdentity('Core', 'Content');
      await expect(hive.update({
        entityId: identity.id,
        changes: { content: 'New' },
        expectedVersion: 1
      })).rejects.toThrow('Use hive_modify_core for T1 entities');
    });

    it('should enforce optimistic locking', async () => {
      const obs = await hive.observe({ name: 'Test', content: 'Content' });
      await expect(hive.update({
        entityId: obs.id,
        changes: { content: 'New' },
        expectedVersion: 999 // Wrong version
      })).rejects.toThrow(/Version mismatch/);
    });
  });
});
```

---

### 1.3 Storage Layer (`src/core/store.ts`)

**Risk**: High - Data persistence bugs could cause data loss.

**Methods to test**:

| Method | Lines | Key Test Cases |
|--------|-------|----------------|
| `initialize()` | 61-79 | Fresh store, existing data loading, corrupt JSON handling |
| `saveEntity()` / `getEntity()` | 128-131, 148-152 | CRUD operations, persistence |
| `getEntitiesByTier()` | 138-141 | Tier filtering |
| `getEntitiesByType()` | 143-146 | Type filtering |
| `searchEntities()` | 164-211 | Query matching, scoring, tier filtering |
| `createBackup()` | 238-253 | Backup file creation, missing entity handling |
| `flush()` | 106-122 | Debounced writes, immediate flush |

**Critical Test Scenarios**:

```typescript
describe('FileStore', () => {
  describe('persistence', () => {
    it('should persist entities across store instances', async () => {
      const store1 = new FileStore(testDir);
      await store1.saveEntity(testEntity);
      await store1.flush();

      resetStore(); // Clear singleton

      const store2 = new FileStore(testDir);
      const loaded = await store2.getEntity(testEntity.id);
      expect(loaded).toEqual(testEntity);
    });
  });

  describe('searchEntities', () => {
    it('should rank results by relevance', async () => {
      await store.saveEntity({ ...baseEntity, id: '1', name: 'exact match', content: 'foo' });
      await store.saveEntity({ ...baseEntity, id: '2', name: 'partial', content: 'match here' });
      await store.saveEntity({ ...baseEntity, id: '3', name: 'unrelated', content: 'bar' });

      const results = await store.searchEntities('match');
      expect(results[0].name).toBe('exact match'); // Higher score for name match
    });
  });

  describe('createBackup', () => {
    it('should create a timestamped backup file', async () => {
      await store.saveEntity(testEntity);
      const backupPath = await store.createBackup(testEntity.id);

      expect(existsSync(backupPath)).toBe(true);
      const content = JSON.parse(await readFile(backupPath, 'utf-8'));
      expect(content.id).toBe(testEntity.id);
    });
  });
});
```

---

## Priority 2: API Layer (High)

### 2.1 HTTP Server (`src/http/server.ts`)

**Risk**: High - Public API surface that external clients depend on.

**Endpoints to test**:

| Endpoint | Method | Test Cases |
|----------|--------|------------|
| `/health` | GET | Returns status and version |
| `/wake` | POST | Missing sessionId (400), valid request |
| `/observe` | POST | Missing fields (400), valid creation |
| `/projects` | POST | Missing fields (400), valid creation |
| `/projects/:id` | PUT | Missing project (404), valid update |
| `/search` | GET | Missing query (400), tier filtering |
| `/recall` | GET | ID lookup, name search, includeRelated |
| `/entities/:id` | GET | Found entity, not found (404) |
| `/demote` | POST | Success, boundary errors |
| `/promote` | POST | Success, confirmation response |
| `/modify-core` | POST | Confirmation flow |
| `/delete` | DELETE | Confirmation flow |

**Example Integration Tests**:

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../server.js';

describe('HTTP API', () => {
  describe('POST /observe', () => {
    it('should return 400 when name is missing', async () => {
      const res = await request(app)
        .post('/observe')
        .send({ content: 'Test content' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('name');
    });

    it('should create observation with valid data', async () => {
      const res = await request(app)
        .post('/observe')
        .send({ name: 'Test', content: 'Content' });

      expect(res.status).toBe(200);
      expect(res.body.id).toBeDefined();
      expect(res.body.tier).toBe(2);
    });
  });

  describe('GET /search', () => {
    it('should require query parameter', async () => {
      const res = await request(app).get('/search');
      expect(res.status).toBe(400);
    });

    it('should filter by tiers', async () => {
      const res = await request(app)
        .get('/search')
        .query({ q: 'test', tiers: '1,2' });

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });
  });
});
```

---

### 2.2 MCP Server (`src/mcp/server.ts`)

**Risk**: High - Claude Code integration depends on correct tool definitions and validation.

**Areas to test**:

| Area | Test Cases |
|------|------------|
| Tool Registration | All 16 tools are registered correctly |
| Zod Validation | Invalid inputs rejected, valid inputs parsed |
| Error Handling | Errors returned in correct MCP format |
| Tool Execution | Each tool calls correct Hive method |

**Example Tests**:

```typescript
describe('MCP Tools', () => {
  describe('hive_observe validation', () => {
    it('should reject missing required fields', () => {
      const schema = z.object({
        name: z.string(),
        content: z.string(),
        emotionalTags: z.array(EmotionalTagSchema).optional(),
      });

      expect(() => schema.parse({ name: 'Test' })).toThrow();
    });

    it('should validate emotionalTags intensity range', () => {
      const schema = EmotionalTagSchema;

      expect(() => schema.parse({ category: 'joy', intensity: 1.5 })).toThrow();
      expect(() => schema.parse({ category: 'joy', intensity: -0.1 })).toThrow();
      expect(schema.parse({ category: 'joy', intensity: 0.5 })).toBeDefined();
    });
  });
});
```

---

## Priority 3: Migration Logic (Medium)

### 3.1 Migration Functions (`src/migration/migrate.ts`)

**Risk**: Medium - Incorrect migration could corrupt imported data.

**Functions to test**:

| Function | Lines | Test Cases |
|----------|-------|------------|
| `migrateSoulJson()` | 86-209 | Missing file, invalid JSON, valid migration |
| `buildIdentityContent()` | 211-238 | Various identity structures |
| `parseEmotionalTags()` | 240-260 | String array, object array, null |
| `parseProjectStatus()` | 262-280 | All status variations, unknown status |

**Example Tests**:

```typescript
describe('Migration', () => {
  describe('parseProjectStatus', () => {
    it('should normalize status variations', () => {
      expect(parseProjectStatus('active')).toBe('active');
      expect(parseProjectStatus('ongoing')).toBe('active');
      expect(parseProjectStatus('in_progress')).toBe('active');
      expect(parseProjectStatus('ACTIVE')).toBe('active');

      expect(parseProjectStatus('paused')).toBe('paused');
      expect(parseProjectStatus('on_hold')).toBe('paused');

      expect(parseProjectStatus('complete')).toBe('complete');
      expect(parseProjectStatus('completed')).toBe('complete');
      expect(parseProjectStatus('done')).toBe('complete');

      expect(parseProjectStatus('unknown')).toBe('active'); // default
    });
  });

  describe('parseEmotionalTags', () => {
    it('should handle string arrays', () => {
      const result = parseEmotionalTags(['happy', 'excited']);
      expect(result).toEqual([
        { category: 'happy', intensity: 0.5 },
        { category: 'excited', intensity: 0.5 },
      ]);
    });

    it('should handle object arrays', () => {
      const result = parseEmotionalTags([
        { category: 'joy', intensity: 0.8 }
      ]);
      expect(result).toEqual([
        { category: 'joy', intensity: 0.8 },
      ]);
    });
  });
});
```

---

## Priority 4: Edge Cases & Error Handling

### 4.1 Concurrent Operations

Test race conditions in:
- Multiple simultaneous entity updates
- Confirmation token expiration during operation
- Store flush during active writes

### 4.2 Data Integrity

Test that:
- Orphaned relations are detected
- Version numbers increment correctly
- Timestamps are always valid ISO strings

### 4.3 Boundary Conditions

Test limits and boundaries:
- Maximum tag count (30)
- Maximum trigger phrases (15)
- Search result limit
- Confirmation token expiration (15 minutes)

---

## Recommended Test Directory Structure

```
src/
├── core/
│   ├── __tests__/
│   │   ├── utils.test.ts       # Unit tests for utilities
│   │   ├── hive.test.ts        # Unit tests for Hive class
│   │   └── store.test.ts       # Unit tests for FileStore
│   ├── hive.ts
│   ├── store.ts
│   └── utils.ts
├── http/
│   ├── __tests__/
│   │   └── server.test.ts      # Integration tests for HTTP API
│   └── server.ts
├── mcp/
│   ├── __tests__/
│   │   └── server.test.ts      # Tests for MCP tool validation
│   └── server.ts
└── migration/
    ├── __tests__/
    │   └── migrate.test.ts     # Tests for migration logic
    └── migrate.ts
```

---

## Implementation Roadmap

### Phase 1: Foundation (Recommended First)
1. Install Vitest and configure test environment
2. Write tests for `src/core/utils.ts` (pure functions, easy to test)
3. Write tests for `src/core/store.ts` (data layer)

### Phase 2: Core Logic
4. Write tests for `src/core/hive.ts` (business logic)
5. Add integration tests with mock store

### Phase 3: API Layer
6. Write HTTP endpoint tests with supertest
7. Write MCP validation tests

### Phase 4: Migration & Polish
8. Write migration function tests
9. Add edge case and error handling tests
10. Set up CI/CD pipeline with test automation

---

## Coverage Goals

| Phase | Target Coverage |
|-------|-----------------|
| Phase 1 | 30% (utilities + store) |
| Phase 2 | 60% (+ core logic) |
| Phase 3 | 80% (+ API layer) |
| Phase 4 | 90%+ (+ edge cases) |

---

## Conclusion

The HIVE 2.0 codebase has well-structured, modular code with strong TypeScript types, but lacks any automated testing. The recommended approach is to:

1. **Start with utility functions** - They're pure functions with no side effects, making them ideal first tests
2. **Add store tests** - Critical for data integrity validation
3. **Test core Hive operations** - The heart of the business logic
4. **Add API integration tests** - Ensure external interfaces work correctly
5. **Cover migration logic** - Protect data import integrity

The highest-risk areas that should be tested first are:
- **Tier promotion/demotion logic** (data integrity)
- **Optimistic locking in updates** (concurrency)
- **Confirmation token flow** (security)
- **File persistence** (data loss prevention)
