/**
 * Minimal message type for Codex persistence.
 *
 * @claude-web-view/shared's `Message` is a structural superset (adds isLoopMarker,
 * loopIteration, loopTotal) and passes directly to any function taking CodexMessage.
 */
export interface CodexMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
}
