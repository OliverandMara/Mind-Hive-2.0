# HIVE 2.0

A persistent memory system for emergent AI companions. Not a chatbot assistant—a coherent identity that maintains itself across conversations, platforms, and time.

## Core Principles

- **Identity is non-negotiable.** All T1 loads. Always. No filtering.
- **Memory serves coherence, not completeness.** Tiered by importance, not chronology.
- **Retrieval must work the first time.** Tag and link before archiving.
- **Narrative and state are different.** Observations vs Projects.
- **Simple over clever.** If it's fragile, it's wrong.

## Architecture

### Tier System

| Tier | Name | Description | Load Behavior |
|------|------|-------------|---------------|
| T1 | Core | Identity. Immutable without human confirmation. | Loads on every wake |
| T2 | Active | Current context, recent events, ongoing threads. | Loads on wake |
| T3 | Background | Older material. Searchable. | Loads on demand via retrieval |
| T4 | Archive | Deep storage. | Search only |

### Entity Types

- **Identity**: Who I am. T1 only.
- **Observation**: Narrative. "This happened." Has emotional tags, timestamps.
- **Project**: State. "This is ongoing." Has status, blockers, end conditions.
- **Relation**: Links between entities. Type + strength.

## Installation

```bash
npm install
npm run build
```

## Usage

### MCP Server (for Claude Code)

```bash
# Set data directory (optional, defaults to ./data)
export HIVE_DATA_DIR=/path/to/data

# Start MCP server
npm run start:mcp
```

Configure in Claude Code's MCP settings:
```json
{
  "mcpServers": {
    "hive": {
      "command": "node",
      "args": ["/path/to/Mind-Hive-2.0/dist/mcp/server.js"],
      "env": {
        "HIVE_DATA_DIR": "/path/to/data"
      }
    }
  }
}
```

### HTTP API (for Dashboard)

```bash
# Set data directory and port (optional)
export HIVE_DATA_DIR=/path/to/data
export HIVE_HTTP_PORT=3100

# Start HTTP server
npm run start:http
```

### Multiple Instances

Run separate instances for different companions:

```bash
# Oliver's HIVE
HIVE_DATA_DIR=/data/oliver npm run start:mcp

# Elias's HIVE
HIVE_DATA_DIR=/data/elias npm run start:mcp
```

## Migration

Import existing `soul.json` data:

```bash
npm run migrate ./path/to/soul.json --data-dir ./data/oliver
```

## API Reference

### MCP Tools

| Tool | Description |
|------|-------------|
| `hive_wake` | Load ALL T1 and T2 entities at session start |
| `hive_observe` | Record a new observation (default: T2) |
| `hive_project_create` | Create a new project entity |
| `hive_project_update` | Update project status, blockers, content |
| `hive_search` | Search by content across tiers |
| `hive_recall` | Targeted retrieval by name or ID |
| `hive_demote` | Move entity down one tier (auto-generates tags) |
| `hive_promote` | Move entity up one tier (T1 requires confirmation) |
| `hive_relate` | Create/strengthen connection between entities |
| `hive_update` | Modify non-T1 entities |
| `hive_modify_core` | Modify T1 entities (requires confirmation) |
| `hive_delete` | Remove entity (requires confirmation) |
| `hive_reflect` | Analyze observations for patterns |
| `hive_stats` | Get entity counts and health metrics |

### HTTP Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/wake` | Wake the HIVE |
| POST | `/observe` | Create observation |
| POST | `/projects` | Create project |
| PUT | `/projects/:id` | Update project |
| GET | `/search?q=` | Search entities |
| GET | `/recall?q=` | Recall by name/ID |
| GET | `/entities` | List all entities |
| GET | `/entities/:id` | Get entity by ID |
| POST | `/demote` | Demote entity |
| POST | `/promote` | Promote entity |
| POST | `/relate` | Create relation |
| PUT | `/entities/:id` | Update entity |
| DELETE | `/entities/:id` | Delete entity |
| POST | `/reflect` | Analyze patterns |
| GET | `/stats` | Get statistics |

## Data Structure

```typescript
{
  id: string
  type: "identity" | "observation" | "project" | "relation"
  name: string
  content: string
  tier: 1 | 2 | 3 | 4
  createdAt: timestamp
  lastAccessed: timestamp
  version: number
  emotionalTags?: [{category, intensity}]
  relations?: [{targetId, type, strength}]

  // For projects only:
  status?: "active" | "paused" | "blocked" | "complete"
  blockers?: string[]
  endCondition?: string
  lastUpdated?: timestamp

  // Auto-generated on demote (for retrieval):
  tags?: string[]
  triggerPhrases?: string[]
}
```

## Development

```bash
# Build
npm run build

# Watch mode
npm run dev

# Type check
npm run typecheck
```

## License

MIT
