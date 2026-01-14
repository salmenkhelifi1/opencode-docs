/**
 * docs_add_openapi - Add documentation from an OpenAPI/Swagger specification
 */

import { z } from 'zod';
import { addPage, upsertSource } from '../services/storage.js';
import { invalidateIndex } from '../services/search.js';
import { getCredential, buildAuthHeaders, extractHost } from '../services/credentials.js';
import type { DocPage } from '../types.js';

export const docsAddOpenapiSchema = z.object({
  url: z.string().url().describe('The OpenAPI JSON URL (e.g., "https://api.example.com/openapi.json")'),
  sourceId: z.string().optional().describe('Optional: custom source ID (auto-generated from URL if not provided)'),
  name: z.string().optional().describe('Optional: display name for the API documentation'),
  description: z.string().optional().describe('Optional: description for the source'),
  authHeader: z.string().optional().describe('Optional: Authorization header value (e.g., "Bearer your-token")'),
  apiKey: z.string().optional().describe('Optional: API key to include in headers'),
});

export type DocsAddOpenapiInput = z.infer<typeof docsAddOpenapiSchema>;

interface OpenAPISpec {
  openapi?: string;
  swagger?: string;
  info?: {
    title?: string;
    description?: string;
    version?: string;
  };
  paths?: Record<string, Record<string, OpenAPIOperation>>;
  tags?: Array<{ name: string; description?: string }>;
}

interface OpenAPIOperation {
  summary?: string;
  description?: string;
  operationId?: string;
  tags?: string[];
  parameters?: Array<{
    name: string;
    in: string;
    required?: boolean;
    description?: string;
    schema?: { type?: string; format?: string; enum?: string[] };
  }>;
  requestBody?: {
    description?: string;
    required?: boolean;
    content?: Record<string, { schema?: object }>;
  };
  responses?: Record<string, {
    description?: string;
    content?: Record<string, { schema?: object }>;
  }>;
}

/** Fetch OpenAPI spec with optional auth */
async function fetchOpenAPISpec(
  url: string, 
  authHeader?: string, 
  apiKey?: string,
  savedHeaders?: Record<string, string>
): Promise<OpenAPISpec> {
  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'User-Agent': 'opencode-docs/1.0',
    ...savedHeaders,
  };
  
  if (authHeader) {
    headers['Authorization'] = authHeader;
  }
  
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }
  
  const response = await fetch(url, { headers });
  
  if (!response.ok) {
    throw new Error(`Failed to fetch OpenAPI spec: ${response.status} ${response.statusText}`);
  }
  
  return response.json() as Promise<OpenAPISpec>;
}

/** Convert an OpenAPI operation to Markdown */
function operationToMarkdown(
  method: string,
  path: string,
  operation: OpenAPIOperation,
  baseInfo: { title?: string; version?: string }
): string {
  const lines: string[] = [];
  
  // Header
  lines.push(`---`);
  lines.push(`api: ${baseInfo.title || 'API'}`);
  lines.push(`version: ${baseInfo.version || 'unknown'}`);
  lines.push(`method: ${method.toUpperCase()}`);
  lines.push(`path: ${path}`);
  lines.push(`---`);
  lines.push('');
  
  // Title
  const title = operation.summary || operation.operationId || `${method.toUpperCase()} ${path}`;
  lines.push(`# ${title}`);
  lines.push('');
  
  // Method and Path
  lines.push(`\`\`\`http`);
  lines.push(`${method.toUpperCase()} ${path}`);
  lines.push(`\`\`\``);
  lines.push('');
  
  // Description
  if (operation.description) {
    lines.push(operation.description);
    lines.push('');
  }
  
  // Tags
  if (operation.tags && operation.tags.length > 0) {
    lines.push(`**Tags:** ${operation.tags.join(', ')}`);
    lines.push('');
  }
  
  // Parameters
  if (operation.parameters && operation.parameters.length > 0) {
    lines.push('## Parameters');
    lines.push('');
    lines.push('| Name | In | Required | Type | Description |');
    lines.push('|------|-----|----------|------|-------------|');
    
    for (const param of operation.parameters) {
      const type = param.schema?.type || 'string';
      const required = param.required ? 'Yes' : 'No';
      const desc = param.description?.replace(/\|/g, '\\|').replace(/\n/g, ' ') || '-';
      lines.push(`| ${param.name} | ${param.in} | ${required} | ${type} | ${desc} |`);
    }
    lines.push('');
  }
  
  // Request Body
  if (operation.requestBody) {
    lines.push('## Request Body');
    lines.push('');
    if (operation.requestBody.description) {
      lines.push(operation.requestBody.description);
      lines.push('');
    }
    if (operation.requestBody.content) {
      const contentTypes = Object.keys(operation.requestBody.content);
      lines.push(`**Content-Type:** ${contentTypes.join(', ')}`);
      lines.push('');
      
      // Try to show schema
      for (const [, content] of Object.entries(operation.requestBody.content)) {
        if (content.schema) {
          lines.push(`\`\`\`json`);
          lines.push(JSON.stringify(content.schema, null, 2));
          lines.push(`\`\`\``);
          lines.push('');
          break; // Only show first schema
        }
      }
    }
  }
  
  // Responses
  if (operation.responses) {
    lines.push('## Responses');
    lines.push('');
    
    for (const [status, response] of Object.entries(operation.responses)) {
      lines.push(`### ${status}`);
      if (response.description) {
        lines.push(response.description);
      }
      lines.push('');
    }
  }
  
  return lines.join('\n');
}

/** Generate a slug for an operation */
function operationToSlug(method: string, path: string, operation: OpenAPIOperation): string {
  // Use operationId if available, otherwise generate from method + path
  if (operation.operationId) {
    return operation.operationId.toLowerCase().replace(/[^a-z0-9]/g, '-');
  }
  
  return `${method}-${path}`
    .toLowerCase()
    .replace(/[{}]/g, '')
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export async function docsAddOpenapi(input: DocsAddOpenapiInput): Promise<string> {
  const { url, authHeader, apiKey, description } = input;
  
  // Check for saved credentials for this host
  const host = extractHost(url);
  const savedCredential = await getCredential(host);
  const savedHeaders = savedCredential ? buildAuthHeaders(savedCredential) : undefined;
  
  try {
    // Fetch the OpenAPI spec (try with saved credentials first if available)
    const spec = await fetchOpenAPISpec(url, authHeader, apiKey, savedHeaders);
    
    // Extract info
    const apiTitle = spec.info?.title || 'API Documentation';
    const apiVersion = spec.info?.version || '1.0';
    const apiDescription = spec.info?.description || description || `API documentation from ${url}`;
    
    // Generate source ID and name
    const sourceId = input.sourceId || apiTitle.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
    const name = input.name || apiTitle;
    
    // Create the source
    await upsertSource({
      id: sourceId,
      name,
      baseUrl: url,
      description: apiDescription,
    });
    
    const pages: DocPage[] = [];
    let added = 0;
    let failed = 0;
    
    // Create an index page
    const indexContent = `---
source: ${url}
type: openapi
version: ${spec.openapi || spec.swagger || 'unknown'}
---

# ${apiTitle}

**Version:** ${apiVersion}

${apiDescription}

## Endpoints

${Object.entries(spec.paths || {}).map(([path, methods]) => {
  return Object.entries(methods)
    .filter(([method]) => ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method.toLowerCase()))
    .map(([method, op]) => {
      const operation = op as OpenAPIOperation;
      return `- \`${method.toUpperCase()}\` **${path}** - ${operation.summary || operation.operationId || 'No description'}`;
    })
    .join('\n');
}).join('\n')}

${spec.tags && spec.tags.length > 0 ? `
## Tags

${spec.tags.map(tag => `- **${tag.name}**${tag.description ? `: ${tag.description}` : ''}`).join('\n')}
` : ''}
`;
    
    // Add index page
    try {
      const indexPage = await addPage(sourceId, 'index', apiTitle, indexContent, url);
      pages.push(indexPage);
      added++;
    } catch (error) {
      console.error('Failed to add index page:', error);
      failed++;
    }
    
    // Process each endpoint
    if (spec.paths) {
      for (const [path, methods] of Object.entries(spec.paths)) {
        for (const [method, operation] of Object.entries(methods)) {
          // Skip non-HTTP methods (like 'parameters', 'servers', etc.)
          if (!['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method.toLowerCase())) {
            continue;
          }
          
          const op = operation as OpenAPIOperation;
          
          try {
            const markdown = operationToMarkdown(method, path, op, spec.info || {});
            const slug = operationToSlug(method, path, op);
            const title = op.summary || op.operationId || `${method.toUpperCase()} ${path}`;
            
            const page = await addPage(sourceId, slug, title, markdown, url);
            pages.push(page);
            added++;
          } catch (error) {
            console.error(`Failed to add ${method} ${path}:`, error);
            failed++;
          }
        }
      }
    }
    
    // Invalidate search index
    invalidateIndex();
    
    let result = `Successfully imported OpenAPI documentation:

**API:** ${apiTitle} v${apiVersion}
**Source ID:** ${sourceId}
**Endpoints added:** ${added}
**Failed:** ${failed}`;

    if (savedCredential) {
      result += `\n\n(Used saved credentials for ${host})`;
    }

    result += `

You can now:
- List all endpoints: \`docs_read sourceId="${sourceId}"\`
- Search the API: \`docs_search query="your search term" sourceId="${sourceId}"\`
- Read a specific endpoint: \`docs_read sourceId="${sourceId}" pagePath="<endpoint-slug>"\``;
    
    return result;
    
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    
    // Check if it's an auth error
    const isAuthError = msg.includes('401') || msg.includes('403') || msg.includes('Unauthorized');
    
    if (isAuthError) {
      return `Authentication required for ${host}

The API returned: ${msg}

To add credentials, use docs_auth:
  docs_auth action="add" host="${host}" type="bearer" value="YOUR_TOKEN"

Or type="cookie" for session cookies:
  docs_auth action="add" host="${host}" type="cookie" value="session=your-session-cookie"

After adding credentials, try docs_add_openapi again.`;
    }
    
    return `Error importing OpenAPI spec from ${url}:

${msg}

If the API requires authentication:
1. First save your credentials:
   docs_auth action="add" host="${host}" type="bearer" value="your-token"

2. Then try again:
   docs_add_openapi url="${url}"`;
  }
}
