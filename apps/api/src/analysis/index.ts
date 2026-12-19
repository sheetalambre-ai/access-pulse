import type { StorageBundle } from '../storage/index.js';

/**
 * Video analysis pipeline boundary (Owner: Agent A).
 *
 * Cross-boundary contract used by Agent B's POST /api/audits route:
 *   void runVideoAnalysisPipeline(input, storage)
 *
 * Planned responsibilities:
 * 1. Upload route video via Gemini Files API (or inline for small buffers) and poll until ACTIVE.
 * 2. Call MODEL_CONFIG.video with videoMetadata.fps = 2 and prompts/video-analysis.md.
 * 3. Validate JSON output against GeminiAnalysisOutputSchema (1 repair retry on error).
 * 4. Extract JPEG evidence frames per finding with ffmpeg-static.
 * 5. Transcribe optional contributor voice note via MODEL_CONFIG.transcribe.
 * 6. Persist updated Audit + Findings (status: 'draft' or 'failed') via storage.repo / storage.media.
 */
export interface AnalyzeAuditInput {
  auditId: string;
  videoBuffer: Buffer;
  mimeType: string;
  voiceNoteBuffer?: Buffer;
  voiceNoteMimeType?: string;
}

export async function runVideoAnalysisPipeline(
  _input: AnalyzeAuditInput,
  _storage: StorageBundle,
): Promise<void> {
  throw new Error('Video analysis pipeline not implemented yet (assigned to Agent A).');
}
