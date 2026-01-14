/**
 * Scraper service - converts HTML to Markdown
 * 
 * Features:
 * - Static HTML scraping (cheerio) - fast, default
 * - Dynamic JS rendering (Playwright) - optional, for JS-heavy sites
 * - Smart content detection with text density scoring
 * - Enhanced selectors for popular doc frameworks
 * - Noise filtering (nav, breadcrumbs, UI elements)
 * - Metadata extraction (description, keywords, modified date)
 * - Link discovery for recursive crawling
 */

import * as cheerio from 'cheerio';
import TurndownService from 'turndown';
import type { ScrapedPage, ScrapeOptions, PageMetadata, DiscoveredLink } from '../types.js';

// Playwright is optional - only loaded when needed
let playwright: typeof import('playwright') | null = null;

/** Lazy load Playwright */
async function getPlaywright() {
  if (!playwright) {
    try {
      playwright = await import('playwright');
    } catch {
      throw new Error(
        'Playwright is not installed. Install it with: npm install playwright && npx playwright install chromium'
      );
    }
  }
  return playwright;
}

// Initialize Turndown with sensible defaults
const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '*',
  strongDelimiter: '**',
});

// Enhanced code block handling with language detection
turndown.addRule('codeBlocks', {
  filter: (node) => {
    return node.nodeName === 'PRE' && node.querySelector('code') !== null;
  },
  replacement: (content, node) => {
    const codeNode = (node as any).querySelector?.('code');
    if (!codeNode) return content;
    
    // Try to extract language from class (multiple patterns)
    const className = codeNode.className || '';
    const langPatterns = [
      /language-(\w+)/,
      /lang-(\w+)/,
      /highlight-(\w+)/,
      /(\w+)-highlight/,
    ];
    
    let lang = '';
    for (const pattern of langPatterns) {
      const match = className.match(pattern);
      if (match) {
        lang = match[1];
        break;
      }
    }
    
    // Also check data attributes
    if (!lang && (node as any).getAttribute) {
      lang = (node as any).getAttribute('data-language') || 
             (node as any).getAttribute('data-lang') || '';
    }
    
    const code = codeNode.textContent || '';
    return `\n\`\`\`${lang}\n${code.trim()}\n\`\`\`\n`;
  },
});

// Handle inline code
turndown.addRule('inlineCode', {
  filter: (node) => {
    return node.nodeName === 'CODE' && 
           node.parentNode?.nodeName !== 'PRE';
  },
  replacement: (content) => {
    if (!content.trim()) return '';
    // Escape backticks in content
    const escaped = content.replace(/`/g, '\\`');
    return `\`${escaped}\``;
  },
});

// Remove unwanted elements
turndown.remove([
  'script', 'style', 'nav', 'footer', 'aside', 'iframe', 'noscript',
  'svg', 'canvas', 'video', 'audio', 'map', 'object', 'embed',
]);

/** User agent for requests */
const USER_AGENT = 'Mozilla/5.0 (compatible; opencode-docs/1.0; +https://opencode.ai)';

/** Elements to remove before content extraction */
const NOISE_SELECTORS = [
  // Navigation
  'nav', 'header', 'footer', 'aside',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
  '.nav', '.navbar', '.navigation', '.header', '.footer', '.sidebar',
  '#nav', '#navbar', '#navigation', '#header', '#footer', '#sidebar',
  
  // UI elements
  '.toc', '.table-of-contents', '.breadcrumb', '.breadcrumbs',
  '.pagination', '.pager', '.page-nav',
  '.comments', '.comment-section', '.disqus',
  '.advertisement', '.ads', '.ad-container',
  '.search', '.search-box', '.search-container',
  '.cookie-banner', '.cookie-consent',
  '.newsletter', '.subscribe',
  '.social-share', '.share-buttons',
  
  // Edit/feedback links
  '[href*="github.com"][href*="/edit/"]',
  '.edit-link', '.edit-page', '.edit-on-github',
  '.feedback', '.page-feedback',
  '.improve-doc', '.suggest-edit',
  'a[href*="edit"]',
  
  // Theme/language toggles
  '.theme-toggle', '.dark-mode-toggle', '.language-selector',
  '[aria-label*="theme"]', '[aria-label*="language"]',
  
  // Mobile menus
  '.mobile-menu', '.mobile-nav', '#mobile-menu',
  '[class*="hamburger"]', '[class*="menu-toggle"]',
  
  // Docusaurus specific
  '.theme-doc-sidebar-container', '.theme-doc-toc-desktop',
  '.theme-doc-footer', '.theme-doc-breadcrumbs',
  '.docSidebarContainer', '.tocCollapsible',
  
  // Nextra specific
  '.nextra-sidebar', '.nextra-toc', '.nextra-breadcrumb',
  '[class*="nextra-nav"]',
  
  // GitBook specific
  '.gitbook-root nav', '.gitbook-root aside',
  
  // ReadTheDocs specific
  '.wy-nav-side', '.wy-nav-content-wrap > nav', '.rst-versions',
  
  // VuePress/VitePress specific
  '.sidebar', '.page-nav', '.edit-link',
  
  // Generic patterns
  '[class*="sidebar"]', '[class*="Sidebar"]',
  '[class*="menu-"]', '[class*="Menu"]',
  '[id*="sidebar"]', '[id*="Sidebar"]',
];

/** Content selectors in priority order (first match wins) */
const CONTENT_SELECTORS = [
  // Semantic HTML5
  'main article',
  'article',
  'main',
  '[role="main"]',
  
  // Docusaurus
  '.theme-doc-markdown',
  '.markdown',
  '.docMainContainer article',
  
  // Nextra
  '.nextra-content',
  'article.nextra-body',
  
  // GitBook
  '.gitbook-root main',
  '.page-inner',
  
  // ReadTheDocs
  '.rst-content',
  '.document',
  '[role="main"] .document',
  
  // VuePress/VitePress
  '.theme-default-content',
  '.vp-doc',
  
  // MkDocs
  '.md-content',
  
  // Generic doc patterns
  '.content',
  '.main-content',
  '.article-content',
  '.doc-content',
  '.docs-content',
  '.documentation-content',
  '.markdown-body',
  '.prose',
  '#content',
  '#main',
  '#main-content',
  '.container main',
  '.wrapper main',
];

/** Fetch HTML content from a URL (static) */
async function fetchHtml(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  
  return response.text();
}

/** Fetch HTML using Playwright (for JS-rendered pages) */
async function fetchHtmlWithPlaywright(url: string, waitTime = 3000): Promise<string> {
  const pw = await getPlaywright();
  
  const browser = await pw.chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  
  try {
    const context = await browser.newContext({
      userAgent: USER_AGENT,
      viewport: { width: 1920, height: 1080 },
    });
    
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    
    // Wait for content to render
    await page.waitForTimeout(waitTime);
    
    // Try to wait for common content selectors
    try {
      await page.waitForSelector('main, article, .content, .markdown', { timeout: 5000 });
    } catch {
      // Content might already be there or use different selectors
    }
    
    const html = await page.content();
    await browser.close();
    
    return html;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/** Extract metadata from HTML */
function extractMetadata(html: string, url: string): PageMetadata {
  const $ = cheerio.load(html);
  
  // Extract description
  const description = 
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="twitter:description"]').attr('content') ||
    '';
  
  // Extract keywords
  const keywordsStr = $('meta[name="keywords"]').attr('content') || '';
  const keywords = keywordsStr
    .split(',')
    .map(k => k.trim())
    .filter(k => k.length > 0);
  
  // Extract last modified
  const lastModified = 
    $('meta[name="last-modified"]').attr('content') ||
    $('meta[property="article:modified_time"]').attr('content') ||
    $('time[datetime]').attr('datetime') ||
    undefined;
  
  // Extract author
  const author = 
    $('meta[name="author"]').attr('content') ||
    $('meta[property="article:author"]').attr('content') ||
    undefined;
  
  // Extract canonical URL
  const canonicalUrl = 
    $('link[rel="canonical"]').attr('href') ||
    $('meta[property="og:url"]').attr('content') ||
    url;
  
  return {
    description: description.slice(0, 500),
    keywords,
    lastModified,
    author,
    canonicalUrl,
  };
}

/** Calculate text density score for an element */
function calculateTextDensity($element: cheerio.Cheerio<any>, $: cheerio.CheerioAPI): number {
  const text = $element.text();
  const html = $element.html() || '';
  
  if (html.length === 0) return 0;
  
  const textLength = text.replace(/\s+/g, ' ').trim().length;
  const htmlLength = html.length;
  
  // Text density = text length / html length
  const density = textLength / htmlLength;
  
  // Bonus for having headers
  const headerCount = $element.find('h1, h2, h3, h4, h5, h6').length;
  const headerBonus = Math.min(headerCount * 0.1, 0.3);
  
  // Bonus for having code blocks
  const codeCount = $element.find('pre, code').length;
  const codeBonus = Math.min(codeCount * 0.05, 0.2);
  
  // Penalty for too many links (navigation-like)
  const linkCount = $element.find('a').length;
  const wordCount = text.split(/\s+/).length;
  const linkPenalty = linkCount > 0 && wordCount > 0 
    ? Math.min((linkCount / wordCount) * 0.5, 0.4) 
    : 0;
  
  return Math.max(0, density + headerBonus + codeBonus - linkPenalty);
}

/** Find the best content element using smart detection */
function findBestContent($: cheerio.CheerioAPI): cheerio.Cheerio<any> | null {
  // First, try priority selectors
  for (const selector of CONTENT_SELECTORS) {
    const $selected = $(selector);
    if ($selected.length > 0) {
      // Clone and clean
      const $content = $selected.first().clone();
      return $content;
    }
  }
  
  // Fallback: find the element with highest text density
  let bestElement: cheerio.Cheerio<any> | null = null;
  let bestScore = 0;
  
  $('div, section, article').each((_, el) => {
    const $el = $(el);
    const score = calculateTextDensity($el, $);
    
    // Minimum requirements
    const text = $el.text();
    const wordCount = text.split(/\s+/).length;
    
    if (wordCount > 100 && score > bestScore) {
      bestScore = score;
      bestElement = $el.clone();
    }
  });
  
  return bestElement;
}

/** Remove noise elements from content */
function removeNoise($content: cheerio.Cheerio<any>, $: cheerio.CheerioAPI): void {
  for (const selector of NOISE_SELECTORS) {
    $content.find(selector).remove();
  }
  
  // Remove empty elements
  $content.find('div, span, p').each((_, el) => {
    const $el = $(el);
    if ($el.text().trim() === '' && $el.find('img, video, iframe').length === 0) {
      $el.remove();
    }
  });
  
  // Remove hidden elements
  $content.find('[hidden], [aria-hidden="true"], .hidden, .sr-only, .visually-hidden').remove();
  
  // Remove UI-only text patterns
  const uiTextPatterns = [
    /^(menu|toggle|close|open|expand|collapse)$/i,
    /^(skip to|jump to)/i,
    /^(show|hide) (menu|sidebar|toc)/i,
  ];
  
  $content.find('button, [role="button"]').each((_, el) => {
    const $el = $(el);
    const text = $el.text().trim();
    for (const pattern of uiTextPatterns) {
      if (pattern.test(text)) {
        $el.remove();
        break;
      }
    }
  });
}

/** Extract the title from HTML */
function extractTitle($: cheerio.CheerioAPI, url: string): string {
  // Try h1 first
  let title = $('h1').first().text().trim();
  
  // Try meta title
  if (!title) {
    title = $('meta[property="og:title"]').attr('content') || '';
  }
  
  // Try page title (often has site name appended)
  if (!title) {
    title = $('title').text().trim();
    // Remove common suffixes like " | Site Name" or " - Documentation"
    title = title.replace(/\s*[|\-–—]\s*[^|\-–—]+$/, '').trim();
  }
  
  // Fallback to URL path
  if (!title) {
    const path = new URL(url).pathname;
    title = path.split('/').pop()?.replace(/[-_]/g, ' ') || 'Untitled';
    title = title.charAt(0).toUpperCase() + title.slice(1);
  }
  
  return title.replace(/\s+/g, ' ').trim();
}

/** Extract the main content from HTML */
function extractMainContent(html: string, url: string): { title: string; html: string; metadata: PageMetadata } {
  const $ = cheerio.load(html);
  
  // Extract metadata first
  const metadata = extractMetadata(html, url);
  
  // Extract title
  const title = extractTitle($, url);
  
  // Remove noise from the entire document first
  for (const selector of NOISE_SELECTORS) {
    $(selector).remove();
  }
  
  // Find best content element
  let $content = findBestContent($);
  
  if (!$content) {
    // Last resort: use body
    $content = $('body').clone();
  }
  
  // Remove noise from content
  removeNoise($content, $);
  
  // Remove the first h1 if it matches the title (to avoid duplication)
  const firstH1 = $content.find('h1').first();
  if (firstH1.length > 0) {
    const h1Text = firstH1.text().trim().toLowerCase();
    if (h1Text === title.toLowerCase() || title.toLowerCase().includes(h1Text)) {
      firstH1.remove();
    }
  }
  
  return {
    title,
    html: $content.html() || '',
    metadata,
  };
}

/** Convert HTML to Markdown */
function htmlToMarkdown(html: string): string {
  let markdown = turndown.turndown(html);
  
  // Clean up excessive newlines
  markdown = markdown.replace(/\n{3,}/g, '\n\n');
  
  // Clean up spaces
  markdown = markdown.replace(/[ \t]+$/gm, '');
  
  // Remove orphaned link references
  markdown = markdown.replace(/^\[\d+\]:\s*$/gm, '');
  
  // Clean up empty list items
  markdown = markdown.replace(/^-\s*$/gm, '');
  
  return markdown.trim();
}

/** Discover internal links for recursive crawling */
export function discoverLinks(html: string, baseUrl: string): DiscoveredLink[] {
  const $ = cheerio.load(html);
  const links: DiscoveredLink[] = [];
  const seen = new Set<string>();
  
  const base = new URL(baseUrl);
  
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    
    try {
      // Resolve relative URLs
      const url = new URL(href, baseUrl);
      
      // Only include same-origin links
      if (url.origin !== base.origin) return;
      
      // Skip anchors, query params only, and non-http
      if (url.href === baseUrl) return;
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      
      // Remove hash
      url.hash = '';
      const normalized = url.href;
      
      // Skip if already seen
      if (seen.has(normalized)) return;
      seen.add(normalized);
      
      // Skip common non-doc paths
      const skipPatterns = [
        /\/(login|signin|signup|register|auth)\/?$/i,
        /\/(search|api|graphql)\/?$/i,
        /\.(png|jpg|jpeg|gif|svg|pdf|zip|tar|gz)$/i,
        /\/(cdn-cgi|_next|_nuxt|__)/i,
      ];
      
      for (const pattern of skipPatterns) {
        if (pattern.test(url.pathname)) return;
      }
      
      const text = $(el).text().trim();
      
      links.push({
        url: normalized,
        text: text.slice(0, 100),
        isInternal: true,
      });
    } catch {
      // Invalid URL, skip
    }
  });
  
  return links;
}

/** Scrape a single URL and convert to Markdown */
export async function scrapeUrl(url: string, options: ScrapeOptions = {}): Promise<ScrapedPage> {
  const {
    usePlaywright = false,
    waitTime = 3000,
    extractLinks = false,
  } = options;
  
  // Fetch HTML
  const html = usePlaywright 
    ? await fetchHtmlWithPlaywright(url, waitTime)
    : await fetchHtml(url);
  
  // Extract content
  const { title, html: contentHtml, metadata } = extractMainContent(html, url);
  const content = htmlToMarkdown(contentHtml);
  
  // Discover links if requested
  const links = extractLinks ? discoverLinks(html, url) : undefined;
  
  // Build header with metadata
  const headerLines = [
    '---',
    `source: ${url}`,
    `scraped: ${new Date().toISOString()}`,
  ];
  
  if (metadata.description) {
    headerLines.push(`description: ${metadata.description.replace(/\n/g, ' ')}`);
  }
  if (metadata.author) {
    headerLines.push(`author: ${metadata.author}`);
  }
  if (metadata.lastModified) {
    headerLines.push(`lastModified: ${metadata.lastModified}`);
  }
  if (metadata.keywords && metadata.keywords.length > 0) {
    headerLines.push(`keywords: ${metadata.keywords.join(', ')}`);
  }
  
  headerLines.push('---', '', `# ${title}`, '');
  
  const header = headerLines.join('\n');
  
  return {
    url,
    title,
    content: header + content,
    metadata,
    links,
  };
}

/** Generate a slug from a URL for use as filename */
export function urlToSlug(url: string): string {
  try {
    const parsed = new URL(url);
    let slug = parsed.pathname
      .replace(/^\//, '')
      .replace(/\/$/, '')
      .replace(/\//g, '-')
      .replace(/[^a-zA-Z0-9-_]/g, '')
      .toLowerCase();
    
    // Handle empty slug
    if (!slug) {
      slug = 'index';
    }
    
    // Limit length
    if (slug.length > 100) {
      slug = slug.slice(0, 100);
    }
    
    return slug;
  } catch {
    return 'page';
  }
}

/** Generate a source ID from a URL */
export function urlToSourceId(url: string): string {
  try {
    const parsed = new URL(url);
    // Use hostname without www
    const id = parsed.hostname.replace(/^www\./, '').replace(/\./g, '-');
    return id.toLowerCase();
  } catch {
    return 'docs';
  }
}

/** Check if Playwright is available */
export async function isPlaywrightAvailable(): Promise<boolean> {
  try {
    await import('playwright');
    return true;
  } catch {
    return false;
  }
}
