/**
 * docs_update - Update/refresh existing documentation
 */

import { z } from 'zod';
import { updateSource, updatePage } from '../services/crawler.js';
import { getSource } from '../services/storage.js';

export const docsUpdateSchema = z.object({
  sourceId: z.string().describe('The source ID to update'),
  pagePath: z.string().optional().describe('Optional: specific page path to update (updates all pages if not provided)'),
  usePlaywright: z.boolean().optional().default(false).describe('Use Playwright for JS-rendered pages'),
});

export type DocsUpdateInput = z.infer<typeof docsUpdateSchema>;

export async function docsUpdate(input: DocsUpdateInput): Promise<string> {
  const { sourceId, pagePath, usePlaywright = false } = input;
  
  try {
    // Verify source exists
    const source = await getSource(sourceId);
    if (!source) {
      return `Error: Source not found: ${sourceId}\n\nUse docs_list to see available sources.`;
    }
    
    if (pagePath) {
      // Update single page
      const result = await updatePage(sourceId, pagePath, { usePlaywright });
      
      if (result.type === 'updated') {
        const sizeDiff = (result.newSize || 0) - (result.previousSize || 0);
        const sizeChange = sizeDiff > 0 ? `+${sizeDiff}` : sizeDiff.toString();
        
        return `Successfully updated page:

**Source:** ${source.name} (${sourceId})
**Page:** ${result.path}
**Previous size:** ${result.previousSize} bytes
**New size:** ${result.newSize} bytes
**Change:** ${sizeChange} bytes`;
      } else if (result.type === 'unchanged') {
        return `Page is unchanged:

**Source:** ${source.name} (${sourceId})
**Page:** ${result.path}
**Size:** ${result.previousSize} bytes

The content has not changed since last scrape.`;
      } else if (result.type === 'failed') {
        return `Failed to update page:

**Source:** ${source.name} (${sourceId})
**Page:** ${result.path}
**Error:** ${result.error}`;
      }
    }
    
    // Update entire source
    const result = await updateSource(sourceId, undefined, { usePlaywright });
    
    const changedPages = result.changes
      .filter(c => c.type === 'updated')
      .map(c => `  - ${c.path}: ${c.previousSize} → ${c.newSize} bytes`)
      .join('\n');
    
    const failedPages = result.changes
      .filter(c => c.type === 'failed')
      .map(c => `  - ${c.path}: ${c.error}`)
      .join('\n');
    
    return `Update complete for ${source.name} (${sourceId}):

**Updated:** ${result.updated} pages
**Unchanged:** ${result.unchanged} pages
**Failed:** ${result.failed} pages
**Added:** ${result.added} pages
${usePlaywright ? '**Mode:** Playwright (JS rendering enabled)' : '**Mode:** Static HTML'}

${result.updated > 0 ? `**Changed pages:**\n${changedPages}` : ''}
${result.failed > 0 ? `\n**Failed pages:**\n${failedPages}` : ''}`;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return `Error updating documentation:\n\n${msg}`;
  }
}
