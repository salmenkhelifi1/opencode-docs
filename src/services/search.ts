/**
 * Search service - full-text search across docs
 */

import FlexSearch from 'flexsearch';
import { getAllPages } from './storage.js';
import type { SearchResult } from '../types.js';

interface IndexedDoc {
  id: string;
  sourceId: string;
  sourceName: string;
  pagePath: string;
  pageTitle: string;
  content: string;
}

let index: FlexSearch.Index | null = null;
let documents: Map<string, IndexedDoc> = new Map();
let lastIndexTime = 0;

/** Build or rebuild the search index */
export async function buildIndex(): Promise<void> {
  const pages = await getAllPages();
  
  // Create new index
  index = new FlexSearch.Index({
    tokenize: 'forward',
    resolution: 9,
  });
  
  documents = new Map();
  
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const id = `${page.sourceId}:${page.page.path}`;
    
    const doc: IndexedDoc = {
      id,
      sourceId: page.sourceId,
      sourceName: page.sourceName,
      pagePath: page.page.path,
      pageTitle: page.page.title,
      content: page.content,
    };
    
    documents.set(id, doc);
    
    // Index title and content
    const searchText = `${doc.pageTitle} ${doc.content}`;
    index.add(i, searchText);
  }
  
  lastIndexTime = Date.now();
}

/** Get or build the search index */
async function getIndex(): Promise<FlexSearch.Index> {
  // Rebuild index if it's stale (older than 5 minutes) or doesn't exist
  const STALE_TIME = 5 * 60 * 1000;
  if (!index || Date.now() - lastIndexTime > STALE_TIME) {
    await buildIndex();
  }
  return index!;
}

/** Extract a snippet around a match */
function extractSnippet(content: string, query: string, maxLength: number = 200): string {
  const lowerContent = content.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const words = lowerQuery.split(/\s+/);
  
  // Find the first occurrence of any query word
  let matchIndex = -1;
  for (const word of words) {
    const idx = lowerContent.indexOf(word);
    if (idx !== -1 && (matchIndex === -1 || idx < matchIndex)) {
      matchIndex = idx;
    }
  }
  
  if (matchIndex === -1) {
    // No match found, return start of content
    return content.substring(0, maxLength) + (content.length > maxLength ? '...' : '');
  }
  
  // Extract snippet around match
  const start = Math.max(0, matchIndex - 50);
  const end = Math.min(content.length, matchIndex + maxLength - 50);
  
  let snippet = content.substring(start, end);
  
  // Clean up snippet
  snippet = snippet.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
  
  if (start > 0) snippet = '...' + snippet;
  if (end < content.length) snippet = snippet + '...';
  
  return snippet;
}

/** Search across all docs */
export async function search(query: string, limit: number = 10): Promise<SearchResult[]> {
  const idx = await getIndex();
  const pages = await getAllPages();
  
  // Search the index
  const results = idx.search(query, limit * 2); // Get more results for filtering
  
  const searchResults: SearchResult[] = [];
  
  for (const resultIndex of results) {
    if (searchResults.length >= limit) break;
    
    const page = pages[resultIndex as number];
    if (!page) continue;
    
    const id = `${page.sourceId}:${page.page.path}`;
    const doc = documents.get(id);
    if (!doc) continue;
    
    searchResults.push({
      sourceId: doc.sourceId,
      sourceName: doc.sourceName,
      pagePath: doc.pagePath,
      pageTitle: doc.pageTitle,
      snippet: extractSnippet(doc.content, query),
      score: 1 - (searchResults.length / limit), // Simple relevance score
    });
  }
  
  return searchResults;
}

/** Invalidate the index (force rebuild on next search) */
export function invalidateIndex(): void {
  index = null;
  documents.clear();
  lastIndexTime = 0;
}
