/**
 * docs_add_sitemap - Crawl an entire documentation site from sitemap
 */

import { z } from 'zod';
import { crawlSitemap } from '../services/crawler.js';
import { urlToSourceId } from '../services/scraper.js';

export const docsAddSitemapSchema = z.object({
  sitemapUrl: z.string().url().describe('The sitemap URL (e.g., "https://docs.example.com/sitemap.xml")'),
  sourceId: z.string().optional().describe('Optional: custom source ID (auto-generated from URL if not provided)'),
  name: z.string().optional().describe('Optional: display name for the source'),
  description: z.string().optional().describe('Optional: description for the source'),
  maxPages: z.number().optional().default(50).describe('Maximum number of pages to crawl (default: 50, max: 200)'),
  urlPattern: z.string().optional().describe('Optional: regex pattern to filter URLs (e.g., "/docs/" to only include URLs containing /docs/)'),
});

export type DocsAddSitemapInput = z.infer<typeof docsAddSitemapSchema>;

export async function docsAddSitemap(input: DocsAddSitemapInput): Promise<string> {
  const { sitemapUrl, description, urlPattern } = input;
  
  // Validate maxPages
  const maxPages = Math.min(input.maxPages || 50, 200);
  
  // Generate source ID and name if not provided
  const sourceId = input.sourceId || urlToSourceId(sitemapUrl);
  const name = input.name || new URL(sitemapUrl).hostname.replace(/^www\./, '');
  
  try {
    let statusLines: string[] = [];
    
    const result = await crawlSitemap(
      {
        sourceId,
        name,
        sitemapUrl,
        description,
        maxPages,
        urlPattern,
      },
(progress) => {
        // Log progress (won't be shown in real-time, but useful for debugging)
        statusLines.push(`[${progress.current}/${progress.total}] ${progress.item}`);
      }
    );
    
    return `Successfully crawled documentation site:

**Source:** ${name} (${sourceId})
**Sitemap:** ${sitemapUrl}
**Pages added:** ${result.added}
**Pages failed:** ${result.failed}
${urlPattern ? `**URL pattern:** ${urlPattern}` : ''}

You can now:
- List all pages with: docs_read sourceId="${sourceId}"
- Search the docs with: docs_search query="your search term" sourceId="${sourceId}"
- List all sources with: docs_list`;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return `Error crawling sitemap ${sitemapUrl}:\n\n${msg}\n\nMake sure the URL points to a valid sitemap.xml file.`;
  }
}
