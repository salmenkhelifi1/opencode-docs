/**
 * docs_remove - Remove a documentation source
 */

import { z } from 'zod';
import { removeSource, getSource, getAllSources } from '../services/storage.js';
import { invalidateIndex } from '../services/search.js';

export const docsRemoveSchema = z.object({
  sourceId: z.string().describe('The source ID to remove (use docs_list to see available sources)'),
  confirm: z.boolean().optional().default(false).describe('Set to true to confirm deletion'),
});

export type DocsRemoveInput = z.infer<typeof docsRemoveSchema>;

export async function docsRemove(input: DocsRemoveInput): Promise<string> {
  const { sourceId, confirm } = input;
  
  // Check if source exists
  const source = await getSource(sourceId);
  if (!source) {
    const sources = await getAllSources();
    let msg = `Error: Source "${sourceId}" not found.\n\n`;
    if (sources.length > 0) {
      msg += 'Available sources:\n';
      for (const s of sources) {
        msg += `- ${s.id} (${s.name})\n`;
      }
    } else {
      msg += 'No documentation sources exist.';
    }
    return msg;
  }
  
  // Require confirmation
  if (!confirm) {
    return `Are you sure you want to remove "${source.name}" (${sourceId})?

This will delete ${source.pageCount} page(s) and cannot be undone.

To confirm, call docs_remove with sourceId="${sourceId}" and confirm=true`;
  }
  
  // Remove the source
  const success = await removeSource(sourceId);
  
  if (success) {
    // Invalidate search index
    invalidateIndex();
    
    return `Successfully removed documentation source "${source.name}" (${sourceId}).

${source.pageCount} page(s) were deleted.`;
  } else {
    return `Error: Failed to remove source "${sourceId}".`;
  }
}
