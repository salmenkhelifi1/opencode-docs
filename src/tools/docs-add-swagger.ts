/**
 * docs_add_swagger - Add documentation from a Swagger UI page
 * 
 * Automatically detects the OpenAPI spec URL from Swagger UI pages
 */

import { z } from 'zod';
import { addPage, upsertSource } from '../services/storage.js';
import { invalidateIndex } from '../services/search.js';
import { getCredential, buildAuthHeaders, extractHost } from '../services/credentials.js';
import type { DocPage } from '../types.js';

export const docsAddSwaggerSchema = z.object({
  url: z.string().url().describe('The Swagger UI page URL (e.g., "https://api.example.com/swagger")'),
  sourceId: z.string().optional().describe('Optional: custom source ID (auto-generated from API title if not provided)'),
  name: z.string().optional().describe('Optional: display name for the API documentation'),
  description: z.string().optional().describe('Optional: description for the source'),
});

export type DocsAddSwaggerInput = z.infer<typeof docsAddSwaggerSchema>;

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

/** Common Swagger/OpenAPI spec URL patterns to try */
function getSpecUrlPatterns(baseUrl: string): string[] {
  const url = new URL(baseUrl);
  const origin = url.origin;
  const pathname = url.pathname.replace(/\/$/, '');
  
  // Common patterns for Swagger/OpenAPI spec locations
  return [
    // Relative to swagger UI path
    `${origin}${pathname}/swagger.json`,
    `${origin}${pathname}/openapi.json`,
    `${origin}${pathname}/api-docs`,
    `${origin}${pathname}/v3/api-docs`,
    `${origin}${pathname}/v2/api-docs`,
    `${origin}${pathname.replace(/\/swagger$/, '')}/swagger.json`,
    `${origin}${pathname.replace(/\/swagger$/, '')}/openapi.json`,
    
    // Root level patterns
    `${origin}/swagger.json`,
    `${origin}/openapi.json`,
    `${origin}/api-docs`,
    `${origin}/v3/api-docs`,
    `${origin}/v2/api-docs`,
    `${origin}/swagger/v1/swagger.json`,
    `${origin}/swagger/v2/swagger.json`,
    `${origin}/swagger/v3/swagger.json`,
    
    // API prefixed patterns
    `${origin}/api/swagger.json`,
    `${origin}/api/openapi.json`,
    `${origin}/api/v1/swagger.json`,
    `${origin}/api/v2/swagger.json`,
    `${origin}/api/v3/swagger.json`,
    `${origin}/api/settings.getOpenApiDocument`,
    
    // Docs patterns
    `${origin}/docs/swagger.json`,
    `${origin}/docs/openapi.json`,
    `${origin}/api-docs.json`,
    `${origin}/openapi/v3/api-docs`,
  ];
}

/** Try to find and fetch the OpenAPI spec */
async function findAndFetchSpec(
  swaggerUrl: string,
  headers: Record<string, string>
): Promise<{ spec: OpenAPISpec; specUrl: string }> {
  const patterns = getSpecUrlPatterns(swaggerUrl);
  const errors: string[] = [];
  
  for (const specUrl of patterns) {
    try {
      const response = await fetch(specUrl, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'opencode-docs/1.0',
          ...headers,
        },
      });
      
      if (response.ok) {
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('json')) {
          const spec = await response.json() as OpenAPISpec;
          
          // Validate it's actually an OpenAPI/Swagger spec
          if (spec.openapi || spec.swagger || spec.paths) {
            return { spec, specUrl };
          }
        }
      }
    } catch (error) {
      errors.push(`${specUrl}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  
  throw new Error(`Could not find OpenAPI spec. Tried ${patterns.length} URLs:\n${errors.slice(0, 5).join('\n')}`);
}

/** Convert an OpenAPI operation to Markdown */
function operationToMarkdown(
  method: string,
  path: string,
  operation: OpenAPIOperation,
  baseInfo: { title?: string; version?: string }
): string {
  const lines: string[] = [];
  
  lines.push(`---`);
  lines.push(`api: ${baseInfo.title || 'API'}`);
  lines.push(`version: ${baseInfo.version || 'unknown'}`);
  lines.push(`method: ${method.toUpperCase()}`);
  lines.push(`path: ${path}`);
  lines.push(`---`);
  lines.push('');
  
  const title = operation.summary || operation.operationId || `${method.toUpperCase()} ${path}`;
  lines.push(`# ${title}`);
  lines.push('');
  
  lines.push(`\`\`\`http`);
  lines.push(`${method.toUpperCase()} ${path}`);
  lines.push(`\`\`\``);
  lines.push('');
  
  if (operation.description) {
    lines.push(operation.description);
    lines.push('');
  }
  
  if (operation.tags && operation.tags.length > 0) {
    lines.push(`**Tags:** ${operation.tags.join(', ')}`);
    lines.push('');
  }
  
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
      
      for (const [, content] of Object.entries(operation.requestBody.content)) {
        if (content.schema) {
          lines.push(`\`\`\`json`);
          lines.push(JSON.stringify(content.schema, null, 2));
          lines.push(`\`\`\``);
          lines.push('');
          break;
        }
      }
    }
  }
  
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

export async function docsAddSwagger(input: DocsAddSwaggerInput): Promise<string> {
  const { url, description } = input;
  
  // Check for saved credentials for this host
  const host = extractHost(url);
  const savedCredential = await getCredential(host);
  const authHeaders = savedCredential ? buildAuthHeaders(savedCredential) : {};
  
  try {
    // Find and fetch the OpenAPI spec
    const { spec, specUrl } = await findAndFetchSpec(url, authHeaders);
    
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
      baseUrl: specUrl,
      description: apiDescription,
    });
    
    const pages: DocPage[] = [];
    let added = 0;
    let failed = 0;
    
    // Create an index page
    const indexContent = `---
source: ${specUrl}
swagger_ui: ${url}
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
      const indexPage = await addPage(sourceId, 'index', apiTitle, indexContent, specUrl);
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
          if (!['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method.toLowerCase())) {
            continue;
          }
          
          const op = operation as OpenAPIOperation;
          
          try {
            const markdown = operationToMarkdown(method, path, op, spec.info || {});
            const slug = operationToSlug(method, path, op);
            const title = op.summary || op.operationId || `${method.toUpperCase()} ${path}`;
            
            const page = await addPage(sourceId, slug, title, markdown, specUrl);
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
    
    let result = `Successfully imported Swagger documentation:

**API:** ${apiTitle} v${apiVersion}
**Source ID:** ${sourceId}
**Spec URL:** ${specUrl}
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
  docs_auth action="add" host="${host}" type="apikey" value="YOUR_API_KEY"

Or for bearer tokens:
  docs_auth action="add" host="${host}" type="bearer" value="YOUR_TOKEN"

After adding credentials, try docs_add_swagger again.`;
    }
    
    return `Error importing Swagger from ${url}:

${msg}

**Tips:**
1. Make sure the URL points to a Swagger UI page
2. If the API requires authentication, save credentials first:
   docs_auth action="add" host="${host}" type="apikey" value="your-key"

3. Or provide the direct OpenAPI spec URL with docs_add_openapi:
   docs_add_openapi url="https://${host}/path/to/openapi.json"`;
  }
}
