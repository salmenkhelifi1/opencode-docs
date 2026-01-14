/**
 * docs_list - List all documentation sources
 */

import { z } from 'zod';
import { getAllSources } from '../services/storage.js';

export const docsListSchema = z.object({});

export async function docsList(): Promise<string> {
  const sources = await getAllSources();
  
  if (sources.length === 0) {
    return 'No documentation sources found.\n\nUse docs_add_url to add documentation from a URL, or docs_add_sitemap to crawl an entire documentation site.';
  }
  
  let result = `# Documentation Sources\n\nFound ${sources.length} source(s):\n\n`;
  
  for (const source of sources) {
    result += `## ${source.name} (${source.id})\n`;
    if (source.description) {
      result += `${source.description}\n`;
    }
    if (source.baseUrl) {
      result += `Base URL: ${source.baseUrl}\n`;
    }
    result += `Pages: ${source.pageCount}\n`;
    result += `Last updated: ${source.updatedAt}\n\n`;
    
    // List first 10 pages
    if (source.pages.length > 0) {
      result += `### Pages:\n`;
      const pagesToShow = source.pages.slice(0, 10);
      for (const page of pagesToShow) {
        result += `- **${page.title}** (${page.path})\n`;
      }
      if (source.pages.length > 10) {
        result += `- ... and ${source.pages.length - 10} more\n`;
      }
      result += '\n';
    }
  }
  
  return result;
}
