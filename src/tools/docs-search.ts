/**
 * docs_search - Search across all documentation
 */

import { z } from 'zod';
import { search } from '../services/search.js';
import { getAllSources } from '../services/storage.js';

export const docsSearchSchema = z.object({
  query: z.string().describe('The search query'),
  limit: z.number().optional().default(10).describe('Maximum number of results (default: 10)'),
  sourceId: z.string().optional().describe('Optional: limit search to a specific source'),
});

export type DocsSearchInput = z.infer<typeof docsSearchSchema>;

export async function docsSearch(input: DocsSearchInput): Promise<string> {
  const { query, limit = 10, sourceId } = input;
  
  if (!query.trim()) {
    return 'Error: Please provide a search query.';
  }
  
  // Check if we have any docs
  const sources = await getAllSources();
  if (sources.length === 0) {
    return 'No documentation sources found.\n\nUse docs_add_url or docs_add_sitemap to add documentation first.';
  }
  
  // Perform search
  let results = await search(query, limit * 2); // Get extra for filtering
  
  // Filter by source if specified
  if (sourceId) {
    results = results.filter(r => r.sourceId === sourceId);
  }
  
  // Limit results
  results = results.slice(0, limit);
  
  if (results.length === 0) {
    let msg = `No results found for "${query}"`;
    if (sourceId) {
      msg += ` in source "${sourceId}"`;
    }
    msg += '.\n\nTry different keywords or check available sources with docs_list.';
    return msg;
  }
  
  let output = `# Search Results for "${query}"\n\nFound ${results.length} result(s):\n\n`;
  
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    output += `## ${i + 1}. ${result.pageTitle}\n`;
    output += `**Source:** ${result.sourceName} (${result.sourceId})\n`;
    output += `**Path:** ${result.pagePath}\n\n`;
    output += `> ${result.snippet}\n\n`;
    output += `---\n\n`;
  }
  
  output += `\nUse docs_read with sourceId and pagePath to read the full content of a result.`;
  
  return output;
}
