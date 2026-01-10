#!/usr/bin/env node
/**
 * HIVE 2.0 Migration CLI
 *
 * Command-line tool for migrating soul.json to HIVE 2.0 format.
 */

import { migrateSoulJson } from './migrate.js';

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(`
HIVE 2.0 Migration Tool

Usage:
  npm run migrate <soul.json path> [options]

Options:
  --data-dir, -d <path>  Destination data directory (default: HIVE_DATA_DIR or ./data)
  --help, -h             Show this help message

Examples:
  npm run migrate ./oliver/soul.json --data-dir ./data/oliver
  npm run migrate ./elias/soul.json --data-dir ./data/elias

Environment Variables:
  HIVE_DATA_DIR          Default data directory
`);
    process.exit(0);
  }

  const soulJsonPath = args[0];
  let dataDir: string | undefined;

  // Parse options
  for (let i = 1; i < args.length; i++) {
    if ((args[i] === '--data-dir' || args[i] === '-d') && args[i + 1]) {
      dataDir = args[i + 1];
      i++;
    }
  }

  console.log('HIVE 2.0 Migration');
  console.log('==================');
  console.log(`Source: ${soulJsonPath}`);
  console.log(`Destination: ${dataDir || process.env.HIVE_DATA_DIR || './data'}`);
  console.log('');

  try {
    const result = await migrateSoulJson(soulJsonPath, dataDir);

    console.log('Results:');
    console.log(`  Identities: ${result.imported.identities}`);
    console.log(`  Observations: ${result.imported.observations}`);
    console.log(`  Projects: ${result.imported.projects}`);
    console.log(`  Total: ${result.imported.total}`);
    console.log('');

    if (result.warnings.length > 0) {
      console.log('Warnings:');
      for (const warning of result.warnings) {
        console.log(`  - ${warning}`);
      }
      console.log('');
    }

    if (result.errors.length > 0) {
      console.log('Errors:');
      for (const error of result.errors) {
        console.log(`  - ${error}`);
      }
      console.log('');
      process.exit(1);
    }

    console.log(result.success ? '✓ Migration complete!' : '⚠ Migration completed with issues');
  } catch (error) {
    console.error('Migration failed:', error);
    process.exit(1);
  }
}

main();
