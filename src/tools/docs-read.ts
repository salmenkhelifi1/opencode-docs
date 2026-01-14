/**
 * docs_read - Read a specific documentation page
 */

import { z } from 'zod';
import { readPage, getSource, listPages } from '../services/storage.js';

export const docsReadSchema = z.object({
  sourceId: z.string().describe('The source ID (e.g., "react", "nextjs")'),
  pagePath: z.string().optional().describe('The page path within the source (e.g., "hooks/useEffect"). If not provided, lists all pages in the source.'),
});

export type DocsReadInput = z.infer<typeof docsReadSchema>;

export async function docsRead(input: DocsReadInput): Promise<string> {
  const { sourceId, pagePath } = input;
  
  // Check if source exists
  const source = await getSource(sourceId);
  if (!source) {
    return `Error: Source "${sourceId}" not found.\n\nUse docs_list to see available sources.`;
  }
  
  // If no page path, list all pages
  if (!pagePath) {
    const pages = await listPages(sourceId);
    if (pages.length === 0) {
      return `Source "${sourceId}" has no pages.`;
    }
    
    let result = `# Pages in ${source.name}\n\n`;
    for (const page of pages) {
      result += `- **${page.title}** - \`${page.path}\`\n`;
      if (page.sourceUrl) {
        result += `  Source: ${page.sourceUrl}\n`;
      }
    }
    result += `\nUse docs_read with sourceId="${sourceId}" and pagePath="<path>" to read a specific page.`;
    return result;
  }
  
  // Read the page
  const content = await readPage(sourceId, pagePath);
  if (!content) {
    // Try to find similar pages
    const pages = await listPages(sourceId);
    const similar = pages.filter(p => 
      p.path.toLowerCase().includes(pagePath.toLowerCase()) ||
      p.title.toLowerCase().includes(pagePath.toLowerCase())
    ).slice(0, 5);
    
    let result = `Error: Page "${pagePath}" not found in source "${sourceId}".\n`;
    if (similar.length > 0) {
      result += `\nDid you mean:\n`;
      for (const page of similar) {
        result += `- ${page.title} (${page.path})\n`;
      }
    }
    return result;
  }
  
  return content;
}
