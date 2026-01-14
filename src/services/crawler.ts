/**
 * Crawler service - crawls sitemaps, recursive links, and scrapes pages
 */

import pLimit from 'p-limit';
import { scrapeUrl, urlToSlug, discoverLinks } from './scraper.js';
import { addPage, upsertSource, getSource, readPage, listPages } from './storage.js';
import { invalidateIndex } from './search.js';
import type { 
  CrawlSitemapOptions, 
  DocPage, 
  RecursiveCrawlOptions, 
  ProgressCallback, 
  ProgressInfo,
  UpdateResult,
  PageChange,
  ScrapeOptions,
} from '../types.js';

/** Fetch and parse a sitemap */
async function fetchSitemap(sitemapUrl: string): Promise<string[]> {
  // Dynamic import for Sitemapper to avoid ESM issues
  const SitemapperModule = await import('sitemapper');
  const Sitemapper = SitemapperModule.default;
  
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sitemap = new (Sitemapper as any)({
    url: sitemapUrl,
    timeout: 30000,
    requestHeaders: {
      'User-Agent': 'opencode-docs/1.0 (Documentation Crawler)',
    },
  });
  
  const { sites } = await sitemap.fetch();
  return sites as string[];
}

/** Filter URLs based on a pattern */
function filterUrls(urls: string[], pattern?: string): string[] {
  if (!pattern) return urls;
  
  try {
    const regex = new RegExp(pattern);
    return urls.filter(url => regex.test(url));
  } catch {
    // Invalid regex, return all URLs
    console.error(`Invalid URL pattern: ${pattern}`);
    return urls;
  }
}

/** Crawl a sitemap and scrape all pages */
export async function crawlSitemap(
  options: CrawlSitemapOptions,
  onProgress?: ProgressCallback,
  scrapeOptions?: ScrapeOptions
): Promise<{ added: number; failed: number; pages: DocPage[] }> {
  const { sourceId, name, sitemapUrl, description, maxPages = 100, urlPattern } = options;
  
  // Fetch sitemap
  let urls = await fetchSitemap(sitemapUrl);
  
  // Filter URLs
  urls = filterUrls(urls, urlPattern);
  
  // Limit number of pages
  urls = urls.slice(0, maxPages);
  
  if (urls.length === 0) {
    throw new Error('No URLs found in sitemap matching the criteria');
  }
  
  // Create or update the source
  const baseUrl = new URL(sitemapUrl).origin;
  await upsertSource({
    id: sourceId,
    name,
    baseUrl,
    description: description || `Documentation from ${baseUrl}`,
  });
  
  // Crawl with concurrency limit
  const limit = pLimit(3); // Max 3 concurrent requests
  let added = 0;
  let failed = 0;
  const pages: DocPage[] = [];
  
  const tasks = urls.map((url, index) => 
    limit(async () => {
      try {
        onProgress?.({
          current: index + 1,
          total: urls.length,
          item: url,
          phase: 'scraping',
        });
        
        const scraped = await scrapeUrl(url, scrapeOptions);
        const slug = urlToSlug(url);
        
        const page = await addPage(
          sourceId,
          slug,
          scraped.title,
          scraped.content,
          url
        );
        
        pages.push(page);
        added++;
      } catch (error) {
        console.error(`Failed to scrape ${url}:`, error);
        failed++;
      }
    })
  );
  
  await Promise.all(tasks);
  
  // Invalidate search index
  invalidateIndex();
  
  return { added, failed, pages };
}

/** Crawl pages recursively starting from a URL */
export async function crawlRecursive(
  options: RecursiveCrawlOptions,
  onProgress?: ProgressCallback
): Promise<{ added: number; failed: number; pages: DocPage[] }> {
  const { 
    sourceId, 
    name, 
    startUrl, 
    description, 
    maxPages = 50, 
    maxDepth = 2,
    urlPattern,
    usePlaywright = false,
  } = options;
  
  // Create or update the source
  const baseUrl = new URL(startUrl).origin;
  await upsertSource({
    id: sourceId,
    name,
    baseUrl,
    description: description || `Documentation from ${baseUrl}`,
  });
  
  const visited = new Set<string>();
  const queue: Array<{ url: string; depth: number }> = [{ url: startUrl, depth: 0 }];
  const pages: DocPage[] = [];
  let added = 0;
  let failed = 0;
  
  const urlRegex = urlPattern ? new RegExp(urlPattern) : null;
  
  onProgress?.({
    current: 0,
    total: 1,
    item: startUrl,
    phase: 'discovering',
    message: 'Starting recursive crawl...',
  });
  
  while (queue.length > 0 && visited.size < maxPages) {
    const { url, depth } = queue.shift()!;
    
    // Skip if already visited
    if (visited.has(url)) continue;
    
    // Skip if doesn't match pattern
    if (urlRegex && !urlRegex.test(url)) continue;
    
    visited.add(url);
    
    onProgress?.({
      current: visited.size,
      total: Math.min(visited.size + queue.length, maxPages),
      item: url,
      phase: 'scraping',
      message: `Depth ${depth}/${maxDepth}`,
    });
    
    try {
      const scraped = await scrapeUrl(url, { 
        usePlaywright, 
        extractLinks: depth < maxDepth,
      });
      
      const slug = urlToSlug(url);
      const page = await addPage(sourceId, slug, scraped.title, scraped.content, url);
      pages.push(page);
      added++;
      
      // Add discovered links to queue
      if (depth < maxDepth && scraped.links) {
        for (const link of scraped.links) {
          if (!visited.has(link.url) && visited.size + queue.length < maxPages) {
            queue.push({ url: link.url, depth: depth + 1 });
          }
        }
      }
    } catch (error) {
      console.error(`Failed to scrape ${url}:`, error);
      failed++;
    }
    
    // Small delay to avoid overwhelming the server
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  
  // Invalidate search index
  invalidateIndex();
  
  return { added, failed, pages };
}

/** Add docs from a single URL */
export async function addFromUrl(
  sourceId: string,
  name: string,
  url: string,
  description?: string,
  scrapeOptions?: ScrapeOptions
): Promise<DocPage> {
  // Check if source exists, create if not
  const existing = await getSource(sourceId);
  if (!existing) {
    const baseUrl = new URL(url).origin;
    await upsertSource({
      id: sourceId,
      name,
      baseUrl,
      description: description || `Documentation from ${baseUrl}`,
    });
  }
  
  // Scrape the URL
  const scraped = await scrapeUrl(url, scrapeOptions);
  const slug = urlToSlug(url);
  
  // Add the page
  const page = await addPage(
    sourceId,
    slug,
    scraped.title,
    scraped.content,
    url
  );
  
  // Invalidate search index
  invalidateIndex();
  
  return page;
}

/** Update all pages in a source by re-scraping */
export async function updateSource(
  sourceId: string,
  onProgress?: ProgressCallback,
  scrapeOptions?: ScrapeOptions
): Promise<UpdateResult> {
  const source = await getSource(sourceId);
  if (!source) {
    throw new Error(`Source not found: ${sourceId}`);
  }
  
  const result: UpdateResult = {
    updated: 0,
    added: 0,
    failed: 0,
    unchanged: 0,
    changes: [],
  };
  
  const pages = await listPages(sourceId);
  const limit = pLimit(3);
  
  const tasks = pages.map((page, index) => 
    limit(async () => {
      if (!page.sourceUrl) {
        result.unchanged++;
        result.changes.push({
          path: page.path,
          type: 'unchanged',
          previousSize: page.size,
          newSize: page.size,
        });
        return;
      }
      
      onProgress?.({
        current: index + 1,
        total: pages.length,
        item: page.sourceUrl,
        phase: 'scraping',
        message: `Updating ${page.title}`,
      });
      
      try {
        // Get old content for comparison
        const oldContent = await readPage(sourceId, page.path);
        const oldSize = page.size;
        
        // Re-scrape
        const scraped = await scrapeUrl(page.sourceUrl, scrapeOptions);
        
        // Check if content changed
        if (oldContent === scraped.content) {
          result.unchanged++;
          result.changes.push({
            path: page.path,
            type: 'unchanged',
            previousSize: oldSize,
            newSize: oldSize,
          });
          return;
        }
        
        // Update the page
        const slug = urlToSlug(page.sourceUrl);
        const updatedPage = await addPage(
          sourceId,
          slug,
          scraped.title,
          scraped.content,
          page.sourceUrl
        );
        
        result.updated++;
        result.changes.push({
          path: page.path,
          type: 'updated',
          previousSize: oldSize,
          newSize: updatedPage.size,
        });
      } catch (error) {
        result.failed++;
        result.changes.push({
          path: page.path,
          type: 'failed',
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })
  );
  
  await Promise.all(tasks);
  
  // Invalidate search index
  invalidateIndex();
  
  return result;
}

/** Update a single page by re-scraping */
export async function updatePage(
  sourceId: string,
  pagePath: string,
  scrapeOptions?: ScrapeOptions
): Promise<PageChange> {
  const source = await getSource(sourceId);
  if (!source) {
    throw new Error(`Source not found: ${sourceId}`);
  }
  
  const page = source.pages.find(p => p.path === pagePath || p.path === `${pagePath}.md`);
  if (!page) {
    throw new Error(`Page not found: ${pagePath}`);
  }
  
  if (!page.sourceUrl) {
    return {
      path: page.path,
      type: 'unchanged',
      previousSize: page.size,
      newSize: page.size,
    };
  }
  
  try {
    const oldContent = await readPage(sourceId, page.path);
    const oldSize = page.size;
    
    const scraped = await scrapeUrl(page.sourceUrl, scrapeOptions);
    
    if (oldContent === scraped.content) {
      return {
        path: page.path,
        type: 'unchanged',
        previousSize: oldSize,
        newSize: oldSize,
      };
    }
    
    const slug = urlToSlug(page.sourceUrl);
    const updatedPage = await addPage(
      sourceId,
      slug,
      scraped.title,
      scraped.content,
      page.sourceUrl
    );
    
    invalidateIndex();
    
    return {
      path: page.path,
      type: 'updated',
      previousSize: oldSize,
      newSize: updatedPage.size,
    };
  } catch (error) {
    return {
      path: page.path,
      type: 'failed',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
