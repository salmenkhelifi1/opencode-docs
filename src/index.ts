#!/usr/bin/env node

/**
 * opencode-docs MCP Server
 * 
 * A local documentation MCP server for OpenCode.
 * Stores docs in ~/.config/opencode/docs/
 * 
 * Tools:
 * - docs_list: List all documentation sources
 * - docs_search: Search across all documentation
 * - docs_read: Read a specific documentation page
 * - docs_add_url: Add documentation from a single URL (with recursive crawling support)
 * - docs_add_sitemap: Crawl an entire documentation site from sitemap
 * - docs_add_openapi: Import OpenAPI/Swagger specification
 * - docs_add_swagger: Import from Swagger UI page
 * - docs_update: Update/refresh existing documentation
 * - docs_preview: Preview scraped content without saving
 * - docs_auth: Manage authentication credentials for API docs
 * - docs_remove: Remove a documentation source
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

import { docsList, docsListSchema } from './tools/docs-list.js';
import { docsRead, docsReadSchema } from './tools/docs-read.js';
import { docsSearch, docsSearchSchema } from './tools/docs-search.js';
import { docsAddUrl, docsAddUrlSchema } from './tools/docs-add-url.js';
import { docsAddSitemap, docsAddSitemapSchema } from './tools/docs-add-sitemap.js';
import { docsAddOpenapi, docsAddOpenapiSchema } from './tools/docs-add-openapi.js';
import { docsAddSwagger, docsAddSwaggerSchema } from './tools/docs-add-swagger.js';
import { docsUpdate, docsUpdateSchema } from './tools/docs-update.js';
import { docsPreview, docsPreviewSchema } from './tools/docs-preview.js';
import { docsAuth, docsAuthSchema } from './tools/docs-auth.js';
import { docsRemove, docsRemoveSchema } from './tools/docs-remove.js';
import { ensureDocsDir, getDocsDir } from './services/storage.js';

// Convert Zod schema to JSON Schema for MCP
function zodToJsonSchema(schema: any): any {
  const shape = schema._def?.shape?.() || schema.shape || {};
  const properties: Record<string, any> = {};
  const required: string[] = [];
  
  for (const [key, value] of Object.entries(shape)) {
    const def = (value as any)._def;
    let type = 'string';
    let description = def?.description || '';
    
    if (def?.typeName === 'ZodNumber') {
      type = 'number';
    } else if (def?.typeName === 'ZodBoolean') {
      type = 'boolean';
    } else if (def?.typeName === 'ZodOptional') {
      const innerDef = def.innerType?._def;
      if (innerDef?.typeName === 'ZodNumber') type = 'number';
      else if (innerDef?.typeName === 'ZodBoolean') type = 'boolean';
      description = innerDef?.description || description;
    } else if (def?.typeName === 'ZodDefault') {
      const innerDef = def.innerType?._def;
      if (innerDef?.typeName === 'ZodNumber') type = 'number';
      else if (innerDef?.typeName === 'ZodBoolean') type = 'boolean';
      else if (innerDef?.typeName === 'ZodOptional') {
        const innerInnerDef = innerDef.innerType?._def;
        if (innerInnerDef?.typeName === 'ZodNumber') type = 'number';
        else if (innerInnerDef?.typeName === 'ZodBoolean') type = 'boolean';
      }
      description = innerDef?.description || description;
    }
    
    properties[key] = { type, description };
    
    // Check if required
    if (def?.typeName !== 'ZodOptional' && def?.typeName !== 'ZodDefault') {
      required.push(key);
    }
  }
  
  return {
    type: 'object',
    properties,
    required: required.length > 0 ? required : undefined,
  };
}

// Tool definitions
const TOOLS = [
  {
    name: 'docs_list',
    description: 'List all available documentation sources stored locally. Shows source names, page counts, and descriptions.',
    inputSchema: zodToJsonSchema(docsListSchema),
  },
  {
    name: 'docs_search',
    description: 'Search across all local documentation. Returns matching pages with snippets. Use this to find relevant documentation.',
    inputSchema: zodToJsonSchema(docsSearchSchema),
  },
  {
    name: 'docs_read',
    description: 'Read a specific documentation page. Provide sourceId and pagePath to read the full content. If pagePath is omitted, lists all pages in the source.',
    inputSchema: zodToJsonSchema(docsReadSchema),
  },
  {
    name: 'docs_add_url',
    description: 'Add documentation from a URL. Features: recursive crawling (follows links), Playwright support for JS-rendered sites (React, Vue, etc.), smart content detection. Use recursive=true to crawl multiple pages.',
    inputSchema: zodToJsonSchema(docsAddUrlSchema),
  },
  {
    name: 'docs_add_sitemap',
    description: 'Crawl an entire documentation site from its sitemap.xml. Scrapes all pages (up to maxPages), converts to Markdown, and stores locally. Use for adding complete doc sites.',
    inputSchema: zodToJsonSchema(docsAddSitemapSchema),
  },
  {
    name: 'docs_add_openapi',
    description: 'Import an OpenAPI/Swagger specification from a direct JSON URL. Converts all API endpoints to searchable documentation. Automatically uses saved credentials for the host.',
    inputSchema: zodToJsonSchema(docsAddOpenapiSchema),
  },
  {
    name: 'docs_add_swagger',
    description: 'Import documentation from a Swagger UI page. Automatically detects the OpenAPI spec URL by trying common patterns. Use this when you have a Swagger UI URL like /swagger or /api-docs.',
    inputSchema: zodToJsonSchema(docsAddSwaggerSchema),
  },
  {
    name: 'docs_update',
    description: 'Update/refresh existing documentation by re-scraping. Can update an entire source or a single page. Detects changes and shows diff summary.',
    inputSchema: zodToJsonSchema(docsUpdateSchema),
  },
  {
    name: 'docs_preview',
    description: 'Preview scraped content without saving. Use this to test scraping before adding docs. Shows extracted content, metadata, and discovered links.',
    inputSchema: zodToJsonSchema(docsPreviewSchema),
  },
  {
    name: 'docs_auth',
    description: 'Manage authentication credentials for documentation sources. Actions: add (save credentials), list (show all), remove (delete), get (show one). Credentials are automatically used when fetching APIs.',
    inputSchema: zodToJsonSchema(docsAuthSchema),
  },
  {
    name: 'docs_remove',
    description: 'Remove a documentation source and all its pages. Requires confirmation.',
    inputSchema: zodToJsonSchema(docsRemoveSchema),
  },
];

async function main() {
  // Ensure docs directory exists
  await ensureDocsDir();
  console.error(`[opencode-docs] Docs directory: ${getDocsDir()}`);
  
  // Create the MCP server
  const server = new Server(
    {
      name: 'opencode-docs',
      version: '1.1.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );
  
  // Handle list tools request
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: TOOLS };
  });
  
  // Handle tool calls
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    
    try {
      let result: string;
      
      switch (name) {
        case 'docs_list':
          result = await docsList();
          break;
          
        case 'docs_search':
          result = await docsSearch(docsSearchSchema.parse(args));
          break;
          
        case 'docs_read':
          result = await docsRead(docsReadSchema.parse(args));
          break;
          
        case 'docs_add_url':
          result = await docsAddUrl(docsAddUrlSchema.parse(args));
          break;
          
        case 'docs_add_sitemap':
          result = await docsAddSitemap(docsAddSitemapSchema.parse(args));
          break;
          
        case 'docs_add_openapi':
          result = await docsAddOpenapi(docsAddOpenapiSchema.parse(args));
          break;
          
        case 'docs_add_swagger':
          result = await docsAddSwagger(docsAddSwaggerSchema.parse(args));
          break;
          
        case 'docs_update':
          result = await docsUpdate(docsUpdateSchema.parse(args));
          break;
          
        case 'docs_preview':
          result = await docsPreview(docsPreviewSchema.parse(args));
          break;
          
        case 'docs_auth':
          result = await docsAuth(docsAuthSchema.parse(args));
          break;
          
        case 'docs_remove':
          result = await docsRemove(docsRemoveSchema.parse(args));
          break;
          
        default:
          return {
            content: [{ type: 'text', text: `Unknown tool: ${name}` }],
            isError: true,
          };
      }
      
      return {
        content: [{ type: 'text', text: result }],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[opencode-docs] Error in ${name}:`, error);
      return {
        content: [{ type: 'text', text: `Error: ${message}` }],
        isError: true,
      };
    }
  });
  
  // Start the server with stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
  
  console.error('[opencode-docs] MCP server started (v1.1.0)');
}

main().catch((error) => {
  console.error('[opencode-docs] Fatal error:', error);
  process.exit(1);
});
