/**
 * Path encoding for Codex conversation persistence.
 *
 * Storage Location: ~/.claude-web-view/codex/{encoded-cwd}/{session-id}.jsonl
 * Encoding matches Claude Code's convention: replace '/' with '-'
 */

import * as path from 'path';
import * as os from 'os';

/** Base directory for Codex conversation persistence */
export const CODEX_PERSISTENCE_DIR = path.join(os.homedir(), '.claude-web-view', 'codex');

/**
 * Encode a working directory path for use as a directory name.
 * Matches Claude Code's encoding: replace '/' with '-'
 *
 * Examples:
 *   /Users/nick/project -> -Users-nick-project
 *   /home/user/code -> -home-user-code
 */
export function encodeWorkingDirectory(workingDir: string): string {
  const normalized = path.resolve(workingDir);
  return normalized.replace(/\//g, '-');
}

/**
 * Get the persistence directory for a specific working directory.
 *
 * @param workingDir - The working directory path
 * @returns Absolute path to the project's persistence directory
 */
export function getProjectDirectory(workingDir: string): string {
  const encoded = encodeWorkingDirectory(workingDir);
  return path.join(CODEX_PERSISTENCE_DIR, encoded);
}

/**
 * Get the full path to a session's JSONL file.
 *
 * @param sessionId - UUID for the conversation session
 * @param workingDir - The working directory path
 * @returns Absolute path to the session's JSONL file
 */
export function getSessionFilePath(sessionId: string, workingDir: string): string {
  const projectDir = getProjectDirectory(workingDir);
  return path.join(projectDir, `${sessionId}.jsonl`);
}
