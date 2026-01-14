/**
 * Types for opencode-docs MCP server
 */

/** Metadata for a single documentation page */
export interface DocPage {
  /** Relative path within the source (e.g., "hooks/useEffect.md") */
  path: string;
  /** Page title extracted from content */
  title: string;
  /** Original URL if scraped from web */
  sourceUrl?: string;
  /** Last updated timestamp */
  updatedAt: string;
  /** File size in bytes */
  size: number;
}

/** Metadata for a documentation source */
export interface DocSource {
  /** Unique identifier/slug for the source (e.g., "react", "nextjs") */
  id: string;
  /** Display name (e.g., "React Documentation") */
  name: string;
  /** Base URL if scraped from web */
  baseUrl?: string;
  /** Description of the documentation */
  description?: string;
  /** When the source was added */
  createdAt: string;
  /** When the source was last updated */
  updatedAt: string;
  /** Number of pages in this source */
  pageCount: number;
  /** List of all pages */
  pages: DocPage[];
}

/** The main manifest file structure */
export interface DocsManifest {
  /** Schema version for future compatibility */
  version: string;
  /** All documentation sources */
  sources: DocSource[];
  /** Last updated timestamp */
  updatedAt: string;
}

/** Search result item */
export interface SearchResult {
  /** Source ID */
  sourceId: string;
  /** Source name */
  sourceName: string;
  /** Page path */
  pagePath: string;
  /** Page title */
  pageTitle: string;
  /** Matching content snippet */
  snippet: string;
  /** Relevance score */
  score: number;
}

/** Options for adding docs from URL */
export interface AddUrlOptions {
  /** Source ID/slug to use */
  sourceId: string;
  /** Display name for the source */
  name: string;
  /** URL to scrape */
  url: string;
  /** Optional description */
  description?: string;
}

/** Options for crawling a sitemap */
export interface CrawlSitemapOptions {
  /** Source ID/slug to use */
  sourceId: string;
  /** Display name for the source */
  name: string;
  /** Sitemap URL */
  sitemapUrl: string;
  /** Optional description */
  description?: string;
  /** Maximum number of pages to crawl (default: 100) */
  maxPages?: number;
  /** URL pattern to match (regex string, optional) */
  urlPattern?: string;
}

/** Page metadata extracted from HTML */
export interface PageMetadata {
  /** Meta description */
  description?: string;
  /** Keywords from meta tags */
  keywords?: string[];
  /** Last modified date */
  lastModified?: string;
  /** Author */
  author?: string;
  /** Canonical URL */
  canonicalUrl?: string;
}

/** Scraped page data */
export interface ScrapedPage {
  /** Original URL */
  url: string;
  /** Extracted title */
  title: string;
  /** Markdown content */
  content: string;
  /** Page metadata */
  metadata?: PageMetadata;
  /** Discovered links (for recursive crawling) */
  links?: DiscoveredLink[];
}

/** Discovered link from a page */
export interface DiscoveredLink {
  /** Full URL */
  url: string;
  /** Link text */
  text: string;
  /** Whether it's an internal link */
  isInternal: boolean;
}

/** Options for scraping a URL */
export interface ScrapeOptions {
  /** Use Playwright for JS-rendered pages */
  usePlaywright?: boolean;
  /** Wait time in ms for Playwright (default: 3000) */
  waitTime?: number;
  /** Extract internal links for recursive crawling */
  extractLinks?: boolean;
  /** Custom CSS selector for content */
  contentSelector?: string;
}

/** Options for recursive crawling */
export interface RecursiveCrawlOptions {
  /** Source ID/slug to use */
  sourceId: string;
  /** Display name for the source */
  name: string;
  /** Starting URL */
  startUrl: string;
  /** Optional description */
  description?: string;
  /** Maximum pages to crawl */
  maxPages?: number;
  /** Maximum depth (1 = only direct links, 2 = links from links, etc.) */
  maxDepth?: number;
  /** URL pattern to match (regex string, optional) */
  urlPattern?: string;
  /** Use Playwright for JS rendering */
  usePlaywright?: boolean;
}

/** Progress callback for long-running operations */
export type ProgressCallback = (progress: ProgressInfo) => void;

/** Progress information */
export interface ProgressInfo {
  /** Current item number */
  current: number;
  /** Total items */
  total: number;
  /** Current URL or item being processed */
  item: string;
  /** Status message */
  message?: string;
  /** Phase of the operation */
  phase?: 'discovering' | 'scraping' | 'indexing';
}

/** Update result */
export interface UpdateResult {
  /** Number of pages updated */
  updated: number;
  /** Number of pages added (new) */
  added: number;
  /** Number of pages that failed */
  failed: number;
  /** Number of pages unchanged */
  unchanged: number;
  /** Details of changes */
  changes: PageChange[];
}

/** Page change info */
export interface PageChange {
  /** Page path */
  path: string;
  /** Type of change */
  type: 'added' | 'updated' | 'unchanged' | 'failed';
  /** Previous size (if updated) */
  previousSize?: number;
  /** New size */
  newSize?: number;
  /** Error message if failed */
  error?: string;
}
