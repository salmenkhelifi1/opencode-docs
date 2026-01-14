/**
 * docs_auth - Manage authentication credentials for documentation sources
 */

import { z } from 'zod';
import {
  getCredential,
  getAllCredentials,
  saveCredential,
  removeCredential,
  extractHost,
} from '../services/credentials.js';

export const docsAuthSchema = z.object({
  action: z.enum(['add', 'list', 'remove', 'get']).describe('Action to perform: add, list, remove, or get'),
  host: z.string().optional().describe('Host/domain for the credential (e.g., "vps.madani.agency"). Required for add, remove, get.'),
  type: z.enum(['bearer', 'cookie', 'apikey', 'basic']).optional().describe('Auth type: bearer (token), cookie, apikey, or basic. Required for add.'),
  value: z.string().optional().describe('The credential value (token, cookie string, api key). Required for add.'),
  description: z.string().optional().describe('Optional description for the credential'),
});

export type DocsAuthInput = z.infer<typeof docsAuthSchema>;

export async function docsAuth(input: DocsAuthInput): Promise<string> {
  const { action, host, type, value, description } = input;
  
  switch (action) {
    case 'add': {
      if (!host) {
        return `Error: 'host' is required for adding a credential.

Example: docs_auth action="add" host="api.example.com" type="bearer" value="your-token-here"`;
      }
      if (!type) {
        return `Error: 'type' is required for adding a credential.

Supported types:
- bearer: Bearer token (sent as "Authorization: Bearer <token>")
- cookie: Cookie string (sent as "Cookie: <value>")
- apikey: API key (sent as "X-API-Key: <value>")
- basic: Basic auth (sent as "Authorization: Basic <base64>")`;
      }
      if (!value) {
        return `Error: 'value' is required for adding a credential.

This is the actual token, cookie, or API key value.`;
      }
      
      const cleanHost = extractHost(host);
      
      await saveCredential({
        host: cleanHost,
        type,
        value,
        description,
      });
      
      return `Successfully saved credential for "${cleanHost}"

**Type:** ${type}
**Description:** ${description || 'None'}

This credential will be automatically used when adding documentation from https://${cleanHost}/*`;
    }
    
    case 'list': {
      const credentials = await getAllCredentials();
      
      if (credentials.length === 0) {
        return `No saved credentials found.

Use docs_auth action="add" to add a credential:
  docs_auth action="add" host="api.example.com" type="bearer" value="your-token"`;
      }
      
      let result = `# Saved Credentials\n\n`;
      result += `Found ${credentials.length} credential(s):\n\n`;
      
      for (const cred of credentials) {
        result += `## ${cred.host}\n`;
        result += `- **Type:** ${cred.type}\n`;
        result += `- **Value:** ${cred.value.substring(0, 10)}${'*'.repeat(Math.min(20, cred.value.length - 10))}\n`;
        if (cred.description) {
          result += `- **Description:** ${cred.description}\n`;
        }
        result += `- **Added:** ${cred.createdAt}\n`;
        result += '\n';
      }
      
      return result;
    }
    
    case 'remove': {
      if (!host) {
        return `Error: 'host' is required for removing a credential.

Use docs_auth action="list" to see all saved credentials.`;
      }
      
      const cleanHost = extractHost(host);
      const removed = await removeCredential(cleanHost);
      
      if (removed) {
        return `Successfully removed credential for "${cleanHost}"`;
      } else {
        return `No credential found for "${cleanHost}"

Use docs_auth action="list" to see all saved credentials.`;
      }
    }
    
    case 'get': {
      if (!host) {
        return `Error: 'host' is required for getting a credential.`;
      }
      
      const cleanHost = extractHost(host);
      const cred = await getCredential(cleanHost);
      
      if (!cred) {
        return `No credential found for "${cleanHost}"

To add one:
  docs_auth action="add" host="${cleanHost}" type="bearer" value="your-token"`;
      }
      
      return `# Credential for ${cred.host}

- **Type:** ${cred.type}
- **Value:** ${cred.value.substring(0, 10)}${'*'.repeat(Math.min(20, cred.value.length - 10))}
${cred.description ? `- **Description:** ${cred.description}` : ''}
- **Added:** ${cred.createdAt}`;
    }
    
    default:
      return `Unknown action: ${action}. Use: add, list, remove, or get.`;
  }
}
