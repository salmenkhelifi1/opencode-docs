/**
 * docs_preview - Preview scraped content without saving
 */

import { z } from 'zod';
import { scrapeUrl, discoverLinks } from '../services/scraper.js';

export const docsPreviewSchema = z.object({
  url: z.string().url().describe('The URL to preview'),
  usePlaywright: z.boolean().optional().default(false).describe('Use Playwright for JS-rendered pages'),
  showLinks: z.boolean().optional().default(false).describe('Show discovered internal links'),
  maxContentLength: z.number().optional().default(3000).describe('Maximum content length to show (default: 3000)'),
});

export type DocsPreviewInput = z.infer<typeof docsPreviewSchema>;

export async function docsPreview(input: DocsPreviewInput): Promise<string> {
  const { 
    url, 
    usePlaywright = false, 
    showLinks = false,
    maxContentLength = 3000,
  } = input;
  
  try {
    const scraped = await scrapeUrl(url, { 
      usePlaywright,
      extractLinks: showLinks,
    });
    
    // Truncate content if too long
    let content = scraped.content;
    let truncated = false;
    if (content.length > maxContentLength) {
      content = content.slice(0, maxContentLength);
      truncated = true;
    }
    
    // Build links section
    let linksSection = '';
    if (showLinks && scraped.links && scraped.links.length > 0) {
      const linkList = scraped.links
        .slice(0, 20)
        .map(l => `  - [${l.text || 'Link'}](${l.url})`)
        .join('\n');
      
      linksSection = `\n\n---\n\n**Discovered Links (${scraped.links.length} total, showing first 20):**\n${linkList}`;
      
      if (scraped.links.length > 20) {
        linksSection += `\n  ... and ${scraped.links.length - 20} more`;
      }
    }
    
    // Build metadata section
    let metadataSection = '';
    if (scraped.metadata) {
      const meta = scraped.metadata;
      const parts = [];
      if (meta.description) parts.push(`**Description:** ${meta.description.slice(0, 200)}${meta.description.length > 200 ? '...' : ''}`);
      if (meta.author) parts.push(`**Author:** ${meta.author}`);
      if (meta.lastModified) parts.push(`**Last Modified:** ${meta.lastModified}`);
      if (meta.keywords && meta.keywords.length > 0) parts.push(`**Keywords:** ${meta.keywords.slice(0, 5).join(', ')}${meta.keywords.length > 5 ? '...' : ''}`);
      
      if (parts.length > 0) {
        metadataSection = `\n\n**Metadata:**\n${parts.join('\n')}`;
      }
    }
    
    return `# Preview: ${scraped.title}

**URL:** ${url}
**Content length:** ${scraped.content.length} characters
${usePlaywright ? '**Mode:** Playwright (JS rendering)' : '**Mode:** Static HTML'}
${metadataSection}

---

## Scraped Content${truncated ? ` (truncated to ${maxContentLength} chars)` : ''}:

${content}${truncated ? '\n\n... [content truncated]' : ''}${linksSection}

---

To save this page, use:
\`docs_add_url url="${url}"${usePlaywright ? ' usePlaywright=true' : ''}\``;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    
    let suggestion = '';
    if (msg.includes('Playwright')) {
      suggestion = '\n\nTo install Playwright: npm install playwright && npx playwright install chromium';
    } else if (msg.includes('timeout') || msg.includes('TIMEOUT')) {
      suggestion = '\n\nTry using usePlaywright=true for JavaScript-heavy sites.';
    }
    
    return `Error previewing ${url}:\n\n${msg}${suggestion}`;
  }
}
