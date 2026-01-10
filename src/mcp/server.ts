#!/usr/bin/env node
/**
 * HIVE 2.0 MCP Server
 *
 * Model Context Protocol server for Claude Code integration.
 * Exposes all HIVE functions as MCP tools.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ToolSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { createHive, Hive } from '../core/hive.js';
import type {
  EmotionalTag,
  ProjectStatus,
  RelationType,
  Tier,
} from '../core/types.js';

// Zod schemas for input validation
const EmotionalTagSchema = z.object({
  category: z.string(),
  intensity: z.number().min(0).max(1),
});

const TierSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);

const ProjectStatusSchema = z.enum(['active', 'paused', 'blocked', 'complete']);

const RelationTypeSchema = z.enum([
  'relates_to',
  'contradicts',
  'supports',
  'precedes',
  'follows',
  'causes',
  'caused_by',
  'part_of',
  'contains',
]);

// Tool definitions
const tools: ToolSchema[] = [
  {
    name: 'hive_wake',
    description: 'Wake the HIVE - loads ALL T1 (core identity) and T2 (active context) entities. Call this at the start of every session.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Unique identifier for this session',
        },
      },
      required: ['sessionId'],
    },
  },
  {
    name: 'hive_observe',
    description: 'Record a new observation. Observations are narrative ("this happened"). Default tier: T2.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Short name/title for the observation',
        },
        content: {
          type: 'string',
          description: 'The observation content',
        },
        emotionalTags: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              category: { type: 'string' },
              intensity: { type: 'number', minimum: 0, maximum: 1 },
            },
            required: ['category', 'intensity'],
          },
          description: 'Emotional context tags',
        },
        relatedTo: {
          type: 'array',
          items: { type: 'string' },
          description: 'IDs of related entities',
        },
        describesPeriod: {
          type: 'string',
          description: 'When this observation describes (e.g., "yesterday", "last week")',
        },
      },
      required: ['name', 'content'],
    },
  },
  {
    name: 'hive_project_create',
    description: 'Create a new project entity. Projects track ongoing state ("this is ongoing"), separate from observations.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Project name',
        },
        content: {
          type: 'string',
          description: 'Project description and details',
        },
        status: {
          type: 'string',
          enum: ['active', 'paused', 'blocked', 'complete'],
          description: 'Current project status',
        },
        blockers: {
          type: 'array',
          items: { type: 'string' },
          description: 'Current blockers preventing progress',
        },
        endCondition: {
          type: 'string',
          description: 'What defines completion of this project',
        },
      },
      required: ['name', 'content', 'status'],
    },
  },
  {
    name: 'hive_project_update',
    description: 'Update an existing project. Automatically tracks lastUpdated.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'ID of the project to update',
        },
        changes: {
          type: 'object',
          properties: {
            content: { type: 'string' },
            status: {
              type: 'string',
              enum: ['active', 'paused', 'blocked', 'complete'],
            },
            blockers: {
              type: 'array',
              items: { type: 'string' },
            },
            endCondition: { type: 'string' },
          },
          description: 'Fields to update',
        },
      },
      required: ['projectId', 'changes'],
    },
  },
  {
    name: 'hive_search',
    description: 'Search entities by content across specified tiers.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query',
        },
        tiers: {
          type: 'array',
          items: { type: 'number', enum: [1, 2, 3, 4] },
          description: 'Tiers to search (default: all)',
        },
        limit: {
          type: 'number',
          description: 'Maximum results to return (default: 20)',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'hive_recall',
    description: 'Targeted retrieval by name or ID. Optionally includes related entities.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Entity name or ID to recall',
        },
        includeRelated: {
          type: 'boolean',
          description: 'Include related entities in results',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'hive_demote',
    description: 'Move entity down one tier. AUTO-GENERATES tags, trigger phrases, and relationship links for retrieval.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: {
          type: 'string',
          description: 'ID of the entity to demote',
        },
        reason: {
          type: 'string',
          description: 'Reason for demotion',
        },
      },
      required: ['entityId'],
    },
  },
  {
    name: 'hive_promote',
    description: 'Move entity up one tier. T1 promotion requires confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: {
          type: 'string',
          description: 'ID of the entity to promote',
        },
        reason: {
          type: 'string',
          description: 'Reason for promotion',
        },
      },
      required: ['entityId'],
    },
  },
  {
    name: 'hive_promote_confirm',
    description: 'Confirm a pending T1 promotion.',
    inputSchema: {
      type: 'object',
      properties: {
        confirmationToken: {
          type: 'string',
          description: 'The confirmation token received from hive_promote',
        },
      },
      required: ['confirmationToken'],
    },
  },
  {
    name: 'hive_relate',
    description: 'Create or strengthen connection between entities.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: {
          type: 'string',
          description: 'ID of the source entity',
        },
        targetId: {
          type: 'string',
          description: 'ID of the target entity',
        },
        type: {
          type: 'string',
          enum: [
            'relates_to',
            'contradicts',
            'supports',
            'precedes',
            'follows',
            'causes',
            'caused_by',
            'part_of',
            'contains',
          ],
          description: 'Type of relationship',
        },
        strength: {
          type: 'number',
          minimum: 0,
          maximum: 1,
          description: 'Relationship strength (0-1)',
        },
      },
      required: ['sourceId', 'targetId', 'type'],
    },
  },
  {
    name: 'hive_update',
    description: 'Modify non-T1 entities. Uses optimistic locking via expectedVersion.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: {
          type: 'string',
          description: 'ID of the entity to update',
        },
        changes: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            content: { type: 'string' },
            emotionalTags: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: { type: 'string' },
                  intensity: { type: 'number' },
                },
              },
            },
          },
          description: 'Fields to update',
        },
        expectedVersion: {
          type: 'number',
          description: 'Expected current version (for optimistic locking)',
        },
      },
      required: ['entityId', 'changes', 'expectedVersion'],
    },
  },
  {
    name: 'hive_modify_core',
    description: 'Modify T1 (core identity) entities. Requires confirmation and creates backup.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: {
          type: 'string',
          description: 'ID of the T1 entity to modify',
        },
        changes: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            content: { type: 'string' },
          },
          description: 'Fields to update',
        },
        reason: {
          type: 'string',
          description: 'Reason for modification (required)',
        },
        confirmationToken: {
          type: 'string',
          description: 'Confirmation token (if confirming a pending modification)',
        },
      },
      required: ['entityId', 'changes', 'reason'],
    },
  },
  {
    name: 'hive_delete',
    description: 'Remove an entity. Requires confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: {
          type: 'string',
          description: 'ID of the entity to delete',
        },
        confirmationToken: {
          type: 'string',
          description: 'Confirmation token (if confirming a pending deletion)',
        },
      },
      required: ['entityId'],
    },
  },
  {
    name: 'hive_reflect',
    description: 'Analyze observations for patterns. Optional, for periodic maintenance.',
    inputSchema: {
      type: 'object',
      properties: {
        timeWindowDays: {
          type: 'number',
          description: 'Number of days to analyze (default: 30)',
        },
        focusTerms: {
          type: 'array',
          items: { type: 'string' },
          description: 'Terms to focus analysis on',
        },
        minObservations: {
          type: 'number',
          description: 'Minimum observations required for analysis (default: 3)',
        },
      },
    },
  },
  {
    name: 'hive_stats',
    description: 'Returns entity counts, health metrics, and recent activity.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

async function main() {
  const dataDir = process.env.HIVE_DATA_DIR;
  const hive = createHive(dataDir);

  const server = new Server(
    {
      name: 'hive-2.0',
      version: '2.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // List available tools
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools,
  }));

  // Handle tool calls
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      let result: unknown;

      switch (name) {
        case 'hive_wake': {
          const input = z.object({ sessionId: z.string() }).parse(args);
          result = await hive.wake(input.sessionId);
          break;
        }

        case 'hive_observe': {
          const input = z.object({
            name: z.string(),
            content: z.string(),
            emotionalTags: z.array(EmotionalTagSchema).optional(),
            relatedTo: z.array(z.string()).optional(),
            describesPeriod: z.string().optional(),
          }).parse(args);
          result = await hive.observe(input);
          break;
        }

        case 'hive_project_create': {
          const input = z.object({
            name: z.string(),
            content: z.string(),
            status: ProjectStatusSchema,
            blockers: z.array(z.string()).optional(),
            endCondition: z.string().optional(),
          }).parse(args);
          result = await hive.projectCreate(input);
          break;
        }

        case 'hive_project_update': {
          const input = z.object({
            projectId: z.string(),
            changes: z.object({
              content: z.string().optional(),
              status: ProjectStatusSchema.optional(),
              blockers: z.array(z.string()).optional(),
              endCondition: z.string().optional(),
            }),
          }).parse(args);
          result = await hive.projectUpdate(input);
          break;
        }

        case 'hive_search': {
          const input = z.object({
            query: z.string(),
            tiers: z.array(TierSchema).optional(),
            limit: z.number().optional(),
          }).parse(args);
          result = await hive.search(input);
          break;
        }

        case 'hive_recall': {
          const input = z.object({
            query: z.string(),
            includeRelated: z.boolean().optional(),
          }).parse(args);
          result = await hive.recall(input);
          break;
        }

        case 'hive_demote': {
          const input = z.object({
            entityId: z.string(),
            reason: z.string().optional(),
          }).parse(args);
          result = await hive.demote(input);
          break;
        }

        case 'hive_promote': {
          const input = z.object({
            entityId: z.string(),
            reason: z.string().optional(),
          }).parse(args);
          result = await hive.promote(input);
          break;
        }

        case 'hive_promote_confirm': {
          const input = z.object({
            confirmationToken: z.string(),
          }).parse(args);
          result = await hive.confirmPromotion(input.confirmationToken);
          break;
        }

        case 'hive_relate': {
          const input = z.object({
            sourceId: z.string(),
            targetId: z.string(),
            type: RelationTypeSchema,
            strength: z.number().min(0).max(1).optional(),
          }).parse(args);
          result = await hive.relate(input);
          break;
        }

        case 'hive_update': {
          const input = z.object({
            entityId: z.string(),
            changes: z.object({
              name: z.string().optional(),
              content: z.string().optional(),
              emotionalTags: z.array(EmotionalTagSchema).optional(),
            }),
            expectedVersion: z.number(),
          }).parse(args);
          result = await hive.update(input);
          break;
        }

        case 'hive_modify_core': {
          const input = z.object({
            entityId: z.string(),
            changes: z.object({
              name: z.string().optional(),
              content: z.string().optional(),
            }),
            reason: z.string(),
            confirmationToken: z.string().optional(),
          }).parse(args);
          result = await hive.modifyCore(input);
          break;
        }

        case 'hive_delete': {
          const input = z.object({
            entityId: z.string(),
            confirmationToken: z.string().optional(),
          }).parse(args);
          result = await hive.delete(input);
          break;
        }

        case 'hive_reflect': {
          const input = z.object({
            timeWindowDays: z.number().optional(),
            focusTerms: z.array(z.string()).optional(),
            minObservations: z.number().optional(),
          }).parse(args || {});
          result = await hive.reflect(input);
          break;
        }

        case 'hive_stats': {
          result = await hive.stats();
          break;
        }

        default:
          throw new Error(`Unknown tool: ${name}`);
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ error: message }),
          },
        ],
        isError: true,
      };
    }
  });

  // Start server
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Handle shutdown
  process.on('SIGINT', async () => {
    await hive.flush();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    await hive.flush();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('Failed to start HIVE MCP server:', error);
  process.exit(1);
});
