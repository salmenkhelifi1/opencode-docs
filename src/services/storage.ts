/**
 * Storage service - manages docs filesystem
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { DocsManifest, DocSource, DocPage } from '../types.js';

const DOCS_DIR = path.join(os.homedir(), '.config', 'opencode', 'docs');
const MANIFEST_FILE = 'manifest.json';

/** Get the docs directory path */
export function getDocsDir(): string {
  return DOCS_DIR;
}

/** Ensure the docs directory exists */
export async function ensureDocsDir(): Promise<void> {
  await fs.mkdir(DOCS_DIR, { recursive: true });
}

/** Get the manifest file path */
function getManifestPath(): string {
  return path.join(DOCS_DIR, MANIFEST_FILE);
}

/** Load the manifest file */
export async function loadManifest(): Promise<DocsManifest> {
  await ensureDocsDir();
  
  try {
    const content = await fs.readFile(getManifestPath(), 'utf-8');
    return JSON.parse(content) as DocsManifest;
  } catch {
    // Return default empty manifest
    return {
      version: '1.0.0',
      sources: [],
      updatedAt: new Date().toISOString(),
    };
  }
}

/** Save the manifest file */
export async function saveManifest(manifest: DocsManifest): Promise<void> {
  await ensureDocsDir();
  manifest.updatedAt = new Date().toISOString();
  await fs.writeFile(getManifestPath(), JSON.stringify(manifest, null, 2), 'utf-8');
}

/** Get a source by ID */
export async function getSource(sourceId: string): Promise<DocSource | null> {
  const manifest = await loadManifest();
  return manifest.sources.find(s => s.id === sourceId) || null;
}

/** Get all sources */
export async function getAllSources(): Promise<DocSource[]> {
  const manifest = await loadManifest();
  return manifest.sources;
}

/** Get the directory for a source */
export function getSourceDir(sourceId: string): string {
  return path.join(DOCS_DIR, sourceId);
}

/** Create or update a source */
export async function upsertSource(source: Omit<DocSource, 'createdAt' | 'updatedAt' | 'pageCount' | 'pages'>): Promise<DocSource> {
  const manifest = await loadManifest();
  const existingIndex = manifest.sources.findIndex(s => s.id === source.id);
  
  const now = new Date().toISOString();
  const newSource: DocSource = {
    ...source,
    createdAt: existingIndex >= 0 ? manifest.sources[existingIndex].createdAt : now,
    updatedAt: now,
    pageCount: existingIndex >= 0 ? manifest.sources[existingIndex].pageCount : 0,
    pages: existingIndex >= 0 ? manifest.sources[existingIndex].pages : [],
  };
  
  if (existingIndex >= 0) {
    manifest.sources[existingIndex] = newSource;
  } else {
    manifest.sources.push(newSource);
  }
  
  await fs.mkdir(getSourceDir(source.id), { recursive: true });
  await saveManifest(manifest);
  
  return newSource;
}

/** Add a page to a source */
export async function addPage(
  sourceId: string,
  pagePath: string,
  title: string,
  content: string,
  sourceUrl?: string
): Promise<DocPage> {
  const manifest = await loadManifest();
  const sourceIndex = manifest.sources.findIndex(s => s.id === sourceId);
  
  if (sourceIndex < 0) {
    throw new Error(`Source not found: ${sourceId}`);
  }
  
  // Ensure .md extension
  const normalizedPath = pagePath.endsWith('.md') ? pagePath : `${pagePath}.md`;
  const fullPath = path.join(getSourceDir(sourceId), normalizedPath);
  
  // Ensure parent directory exists
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  
  // Write the content
  await fs.writeFile(fullPath, content, 'utf-8');
  
  const stats = await fs.stat(fullPath);
  const now = new Date().toISOString();
  
  const page: DocPage = {
    path: normalizedPath,
    title,
    sourceUrl,
    updatedAt: now,
    size: stats.size,
  };
  
  // Update or add the page in the manifest
  const existingPageIndex = manifest.sources[sourceIndex].pages.findIndex(p => p.path === normalizedPath);
  if (existingPageIndex >= 0) {
    manifest.sources[sourceIndex].pages[existingPageIndex] = page;
  } else {
    manifest.sources[sourceIndex].pages.push(page);
  }
  
  manifest.sources[sourceIndex].pageCount = manifest.sources[sourceIndex].pages.length;
  manifest.sources[sourceIndex].updatedAt = now;
  
  await saveManifest(manifest);
  
  return page;
}

/** Read a page's content */
export async function readPage(sourceId: string, pagePath: string): Promise<string | null> {
  const normalizedPath = pagePath.endsWith('.md') ? pagePath : `${pagePath}.md`;
  const fullPath = path.join(getSourceDir(sourceId), normalizedPath);
  
  try {
    return await fs.readFile(fullPath, 'utf-8');
  } catch {
    return null;
  }
}

/** Remove a source and all its pages */
export async function removeSource(sourceId: string): Promise<boolean> {
  const manifest = await loadManifest();
  const sourceIndex = manifest.sources.findIndex(s => s.id === sourceId);
  
  if (sourceIndex < 0) {
    return false;
  }
  
  // Remove directory
  const sourceDir = getSourceDir(sourceId);
  try {
    await fs.rm(sourceDir, { recursive: true, force: true });
  } catch {
    // Directory might not exist
  }
  
  // Remove from manifest
  manifest.sources.splice(sourceIndex, 1);
  await saveManifest(manifest);
  
  return true;
}

/** List all page files in a source */
export async function listPages(sourceId: string): Promise<DocPage[]> {
  const source = await getSource(sourceId);
  return source?.pages || [];
}

/** Get all pages from all sources (for search indexing) */
export async function getAllPages(): Promise<Array<{ sourceId: string; sourceName: string; page: DocPage; content: string }>> {
  const sources = await getAllSources();
  const result: Array<{ sourceId: string; sourceName: string; page: DocPage; content: string }> = [];
  
  for (const source of sources) {
    for (const page of source.pages) {
      const content = await readPage(source.id, page.path);
      if (content) {
        result.push({
          sourceId: source.id,
          sourceName: source.name,
          page,
          content,
        });
      }
    }
  }
  
  return result;
}
