/**
 * Codex Conversation Persistence
 *
 * Writes Codex conversation messages to JSONL files for persistence across server restarts.
 *
 * WHY SEPARATE FROM CLAUDE: Codex CLI doesn't support session resumption like Claude Code does.
 * Claude Code writes its own JSONL files that can be resumed with --resume. Codex doesn't, so
 * we maintain our own persistence layer to enable conversation history across restarts.
 *
 * Entry Format:
 * {"type":"user","timestamp":"2026-01-28T...","message":{"role":"user","content":"..."}}
 * {"type":"assistant","timestamp":"2026-01-28T...","message":{"role":"assistant","content":"..."}}
 *
 * CRITICAL: Persistence failures are logged but don't throw - they should never break active conversations.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { CodexMessage } from './types';
import { getProjectDirectory, getSessionFilePath } from './paths';

/**
 * JSONL entry structure for Codex messages.
 * Uses same structure as Claude Code for compatibility with our loader.
 */
interface CodexJsonlEntry {
  type: 'user' | 'assistant' | 'system';
  timestamp: string;
  cwd?: string;
  message: {
    role: 'user' | 'assistant' | 'system';
    content: string | Array<{ type: string; text: string }>;
  };
}

/**
 * Format a message as a JSONL entry (single line of JSON).
 * Uses same format as Claude Code's JSONL for compatibility.
 */
function formatMessageAsJsonl(message: CodexMessage, workingDir?: string): string {
  const entry: CodexJsonlEntry = {
    type: message.role,
    timestamp: message.timestamp.toISOString(),
    message: {
      role: message.role,
      // For assistant messages, wrap in content array like Claude Code does
      content: message.role === 'assistant'
        ? [{ type: 'text', text: message.content }]
        : message.content,
    },
  };

  if (workingDir) {
    entry.cwd = workingDir;
  }

  return JSON.stringify(entry) + '\n';
}

/**
 * Ensure the project directory exists, creating it if necessary.
 */
async function ensureDirectoryExists(projectDir: string): Promise<void> {
  try {
    await fs.promises.mkdir(projectDir, { recursive: true });
  } catch (error) {
    console.error(`[codex-persist] Failed to create directory ${projectDir}:`, error);
  }
}

/**
 * Write a single message to the session's JSONL file.
 * Uses append mode to add to existing file or create new one.
 *
 * CRITICAL: This function catches and logs all errors - it never throws.
 * Persistence failures should not break active conversations.
 *
 * @param sessionId - UUID for the conversation session
 * @param workingDir - The working directory path
 * @param message - The message to persist
 */
export async function writeCodexMessage(
  sessionId: string,
  workingDir: string,
  message: CodexMessage
): Promise<void> {
  try {
    const projectDir = getProjectDirectory(workingDir);
    const filePath = getSessionFilePath(sessionId, workingDir);

    await ensureDirectoryExists(projectDir);

    const jsonlLine = formatMessageAsJsonl(message, workingDir);

    await fs.promises.appendFile(filePath, jsonlLine, 'utf-8');

    console.log(`[codex-persist] Wrote ${message.role} message to ${path.basename(filePath)}`);
  } catch (error) {
    console.error(
      `[codex-persist] Failed to write message for session ${sessionId}:`,
      error
    );
  }
}

/**
 * Write multiple messages to the session's JSONL file in bulk.
 * Useful for initializing a new session file with existing messages.
 *
 * @param sessionId - UUID for the conversation session
 * @param workingDir - The working directory path
 * @param messages - Array of messages to persist
 */
export async function writeCodexMessages(
  sessionId: string,
  workingDir: string,
  messages: CodexMessage[]
): Promise<void> {
  try {
    const projectDir = getProjectDirectory(workingDir);
    const filePath = getSessionFilePath(sessionId, workingDir);

    await ensureDirectoryExists(projectDir);

    const jsonlLines = messages.map((msg, i) =>
      formatMessageAsJsonl(msg, i === 0 ? workingDir : undefined)
    ).join('');

    await fs.promises.writeFile(filePath, jsonlLines, 'utf-8');

    console.log(
      `[codex-persist] Wrote ${messages.length} messages to ${path.basename(filePath)}`
    );
  } catch (error) {
    console.error(
      `[codex-persist] Failed to write messages for session ${sessionId}:`,
      error
    );
  }
}

/**
 * Check if a session file exists.
 *
 * @param sessionId - UUID for the conversation session
 * @param workingDir - The working directory path
 * @returns True if the session file exists
 */
export async function sessionFileExists(
  sessionId: string,
  workingDir: string
): Promise<boolean> {
  try {
    const filePath = getSessionFilePath(sessionId, workingDir);
    await fs.promises.access(filePath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}
