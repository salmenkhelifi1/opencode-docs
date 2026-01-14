/**
 * docs_add_url - Add documentation from a single URL
 * Enhanced with Playwright support and recursive crawling options
 */

import { z } from 'zod';
import { addFromUrl, crawlRecursive } from '../services/crawler.js';
import { urlToSourceId } from '../services/scraper.js';

export const docsAddUrlSchema = z.object({
  url: z.string().url().describe('The URL to scrape'),
  sourceId: z.string().optional().describe('Optional: custom source ID (auto-generated from URL if not provided)'),
  name: z.string().optional().describe('Optional: display name for the source'),
  description: z.string().optional().describe('Optional: description for the source'),
  usePlaywright: z.boolean().optional().default(false).describe('Use Playwright for JS-rendered pages (slower but handles React/Vue/Angular sites)'),
  recursive: z.boolean().optional().default(false).describe('Recursively crawl linked pages'),
  maxPages: z.number().optional().default(20).describe('Maximum pages to crawl when recursive is true (default: 20)'),
  maxDepth: z.number().optional().default(2).describe('Maximum depth for recursive crawling (default: 2)'),
  urlPattern: z.string().optional().describe('Optional: regex pattern to filter URLs during recursive crawl'),
});

export type DocsAddUrlInput = z.infer<typeof docsAddUrlSchema>;

export async function docsAddUrl(input: DocsAddUrlInput): Promise<string> {
  const { 
    url, 
    description, 
    usePlaywright = false,
    recursive = false,
    maxPages = 20,
    maxDepth = 2,
    urlPattern,
  } = input;
  
  // Generate source ID and name if not provided
  const sourceId = input.sourceId || urlToSourceId(url);
  const name = input.name || new URL(url).hostname.replace(/^www\./, '');
  
  try {
    if (recursive) {
      // Recursive crawl
      const result = await crawlRecursive({
        sourceId,
        name,
        startUrl: url,
        description,
        maxPages,
        maxDepth,
        urlPattern,
        usePlaywright,
      });
      
      return `Successfully crawled documentation recursively:

**Source:** ${name} (${sourceId})
**Starting URL:** ${url}
**Pages added:** ${result.added}
**Pages failed:** ${result.failed}
**Max depth:** ${maxDepth}
${urlPattern ? `**URL pattern:** ${urlPattern}` : ''}
${usePlaywright ? '**Mode:** Playwright (JS rendering enabled)' : '**Mode:** Static HTML'}

You can now:
- Search the docs with: docs_search query="your term" sourceId="${sourceId}"
- List all pages with: docs_read sourceId="${sourceId}"
- Update all pages with: docs_update sourceId="${sourceId}"`;
    } else {
      // Single page
      const page = await addFromUrl(sourceId, name, url, description, { usePlaywright });
      
      return `Successfully added documentation page:

**Source:** ${name} (${sourceId})
**Page:** ${page.title}
**Path:** ${page.path}
**URL:** ${url}
${usePlaywright ? '**Mode:** Playwright (JS rendering enabled)' : '**Mode:** Static HTML'}

You can now:
- Search this doc with: docs_search query="${page.title}"
- Read this page with: docs_read sourceId="${sourceId}" pagePath="${page.path}"
- Add more pages from the same source using docs_add_url with sourceId="${sourceId}"
- Enable recursive crawling with: docs_add_url url="${url}" recursive=true`;
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    
    // Provide helpful suggestions based on error
    let suggestion = '';
    if (msg.includes('Playwright')) {
      suggestion = '\n\nTo install Playwright: npm install playwright && npx playwright install chromium';
    } else if (msg.includes('timeout') || msg.includes('TIMEOUT')) {
      suggestion = '\n\nTry using usePlaywright=true for JavaScript-heavy sites.';
    }
    
    return `Error adding documentation from ${url}:\n\n${msg}${suggestion}`;
  }
}
