#!/usr/bin/env node

/**
 * codex-persist CLI
 *
 * Usage:
 *   codex-persist write  <session-id> <cwd> <role> <content>
 *   codex-persist exists <session-id> <cwd>
 *   codex-persist path   <session-id> <cwd>
 *
 * Examples:
 *   codex-persist write abc-123 /Users/nick/project user "Fix the login bug"
 *   codex-persist exists abc-123 /Users/nick/project   # exits 0 if exists, 1 if not
 *   codex-persist path abc-123 /Users/nick/project      # prints file path to stdout
 */

import { writeCodexMessage, sessionFileExists } from './persistence';
import { getSessionFilePath } from './paths';

const USAGE = `Usage:
  codex-persist write  <session-id> <cwd> <role> <content>
  codex-persist exists <session-id> <cwd>
  codex-persist path   <session-id> <cwd>`;

type Role = 'user' | 'assistant' | 'system';
const VALID_ROLES = new Set<string>(['user', 'assistant', 'system']);

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  if (!command) {
    console.error(USAGE);
    process.exit(1);
  }

  switch (command) {
    case 'write': {
      const [sessionId, cwd, role, content] = args;
      if (!sessionId || !cwd || !role || !content) {
        console.error('Error: write requires <session-id> <cwd> <role> <content>');
        console.error(USAGE);
        process.exit(1);
      }
      if (!VALID_ROLES.has(role)) {
        console.error(`Error: role must be one of: user, assistant, system (got "${role}")`);
        process.exit(1);
      }
      await writeCodexMessage(sessionId, cwd, {
        role: role as Role,
        content,
        timestamp: new Date(),
      });
      break;
    }

    case 'exists': {
      const [sessionId, cwd] = args;
      if (!sessionId || !cwd) {
        console.error('Error: exists requires <session-id> <cwd>');
        console.error(USAGE);
        process.exit(1);
      }
      const exists = await sessionFileExists(sessionId, cwd);
      process.exit(exists ? 0 : 1);
    }

    case 'path': {
      const [sessionId, cwd] = args;
      if (!sessionId || !cwd) {
        console.error('Error: path requires <session-id> <cwd>');
        console.error(USAGE);
        process.exit(1);
      }
      console.log(getSessionFilePath(sessionId, cwd));
      break;
    }

    default:
      console.error(`Unknown command: ${command}`);
      console.error(USAGE);
      process.exit(1);
  }
}

main();
