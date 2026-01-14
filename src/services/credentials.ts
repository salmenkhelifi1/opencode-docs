/**
 * Credentials service - manages authentication for different hosts
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const CREDENTIALS_FILE = path.join(os.homedir(), '.config', 'opencode', 'docs', 'credentials.json');

export interface Credential {
  /** Host/domain (e.g., "vps.madani.agency") */
  host: string;
  /** Type of authentication */
  type: 'bearer' | 'cookie' | 'apikey' | 'basic';
  /** The credential value (token, cookie, api key, etc.) */
  value: string;
  /** Optional description */
  description?: string;
  /** When the credential was added */
  createdAt: string;
}

interface CredentialsStore {
  version: string;
  credentials: Credential[];
}

/** Load credentials from file */
async function loadCredentials(): Promise<CredentialsStore> {
  try {
    const content = await fs.readFile(CREDENTIALS_FILE, 'utf-8');
    return JSON.parse(content) as CredentialsStore;
  } catch {
    return { version: '1.0.0', credentials: [] };
  }
}

/** Save credentials to file */
async function saveCredentials(store: CredentialsStore): Promise<void> {
  const dir = path.dirname(CREDENTIALS_FILE);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(CREDENTIALS_FILE, JSON.stringify(store, null, 2), 'utf-8');
}

/** Get credential for a specific host */
export async function getCredential(host: string): Promise<Credential | null> {
  const store = await loadCredentials();
  return store.credentials.find(c => c.host === host) || null;
}

/** Get all credentials */
export async function getAllCredentials(): Promise<Credential[]> {
  const store = await loadCredentials();
  return store.credentials;
}

/** Add or update a credential */
export async function saveCredential(credential: Omit<Credential, 'createdAt'>): Promise<void> {
  const store = await loadCredentials();
  
  const existingIndex = store.credentials.findIndex(c => c.host === credential.host);
  const newCredential: Credential = {
    ...credential,
    createdAt: new Date().toISOString(),
  };
  
  if (existingIndex >= 0) {
    store.credentials[existingIndex] = newCredential;
  } else {
    store.credentials.push(newCredential);
  }
  
  await saveCredentials(store);
}

/** Remove a credential */
export async function removeCredential(host: string): Promise<boolean> {
  const store = await loadCredentials();
  const index = store.credentials.findIndex(c => c.host === host);
  
  if (index < 0) {
    return false;
  }
  
  store.credentials.splice(index, 1);
  await saveCredentials(store);
  return true;
}

/** Build headers from a credential */
export function buildAuthHeaders(credential: Credential): Record<string, string> {
  const headers: Record<string, string> = {};
  
  switch (credential.type) {
    case 'bearer':
      headers['Authorization'] = `Bearer ${credential.value}`;
      break;
    case 'cookie':
      headers['Cookie'] = credential.value;
      break;
    case 'apikey':
      headers['X-API-Key'] = credential.value;
      break;
    case 'basic':
      headers['Authorization'] = `Basic ${credential.value}`;
      break;
  }
  
  return headers;
}

/** Extract host from URL */
export function extractHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
