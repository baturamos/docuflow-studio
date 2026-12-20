import type { SavedTemplate, TemplateCategory } from '../types';

interface ApiTemplateRecord {
  id: string;
  title: string;
  category?: TemplateCategory;
  fileName?: string;
  file_name?: string;
  fileUrl?: string;
  file_url?: string;
  fileType?: 'pdf' | 'image';
  file_type?: 'pdf' | 'image';
  mimeType?: string;
  thumbnailUrl?: string;
  thumbnail_url?: string;
  thumbnailDataUrl?: string;
  createdAt?: string;
  created_at?: string;
}

interface LocalTemplateRecord {
  id: string;
  title: string;
  category?: TemplateCategory;
  fileName: string;
  fileType: 'pdf' | 'image';
  mimeType: string;
  thumbnailUrl: string;
  createdAt: string;
  fileBuffer: ArrayBuffer;
}

const DB_NAME = 'docuflow_templates_db';
const DB_VERSION = 1;
const STORE_NAME = 'templates';
const ADMIN_SESSION_KEY = 'docuflow_admin_password';

export function getStoredAdminPassword(): string | null {
  try {
    const val = sessionStorage.getItem(ADMIN_SESSION_KEY);
    return val && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}

export function setStoredAdminPassword(password: string): void {
  try {
    sessionStorage.setItem(ADMIN_SESSION_KEY, password);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredAdminPassword(): void {
  try {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface AdminCheckResult {
  ok: boolean;
  error?: 'INVALID_PASSWORD' | 'API_UNAVAILABLE' | 'SERVER_ERROR';
}

/**
 * Verifies the admin password strictly on the server via `POST /api/admin-check`.
 * Never embeds or checks passwords in client code.
 */
export async function verifyAdminPassword(password: string): Promise<AdminCheckResult> {
  try {
    const res = await fetch('/api/admin-check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, error: 'API_UNAVAILABLE' };
    }

    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (res.status >= 500) {
      return { ok: false, error: 'SERVER_ERROR' };
    }
    if (data.ok === true) {
      return { ok: true };
    }
    return { ok: false, error: 'INVALID_PASSWORD' };
  } catch {
    return { ok: false, error: 'API_UNAVAILABLE' };
  }
}

function openTemplatesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function getAllLocalRecords(): Promise<LocalTemplateRecord[]> {
  try {
    const db = await openTemplatesDb();
    return await new Promise<LocalTemplateRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as LocalTemplateRecord[]) ?? []);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

async function getLocalRecordById(id: string): Promise<LocalTemplateRecord | null> {
  const db = await openTemplatesDb();
  return new Promise<LocalTemplateRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as LocalTemplateRecord | undefined) ?? null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function putLocalRecord(record: LocalTemplateRecord): Promise<void> {
  const db = await openTemplatesDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save template in IndexedDB'));
    };
  });
}

async function deleteLocalRecord(id: string): Promise<void> {
  const db = await openTemplatesDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete template from IndexedDB'));
    };
  });
}

function inferFileType(fileName: string, mimeType: string): 'pdf' | 'image' {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    return 'pdf';
  }
  return 'image';
}

function inferMimeType(fileName: string, mimeType: string): string {
  if (mimeType) return mimeType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode file as base64'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function normalizeApiRecords(records: ApiTemplateRecord[]): SavedTemplate[] {
  return records
    .filter((item) => Boolean(item && item.id && (item.fileUrl || item.file_url)))
    .map((item) => {
      const fileUrl = item.fileUrl || item.file_url || '';
      const fileName = item.fileName || item.file_name || `${item.title || item.id}.pdf`;
      const mimeType = inferMimeType(fileName, item.mimeType || '');
      const fileType = item.fileType || item.file_type || inferFileType(fileName, mimeType);
      return {
        id: item.id,
        title: item.title || fileName.replace(/\.[^.]+$/, ''),
        category: item.category === 'outgoing' ? 'outgoing' : ('incoming' as const),
        fileName,
        fileType,
        mimeType,
        thumbnailUrl: item.thumbnailUrl || item.thumbnail_url || item.thumbnailDataUrl || '',
        createdAt: item.createdAt || item.created_at || new Date(0).toISOString(),
        source: 'shared' as const,
        fileUrl,
      };
    });
}

async function fetchApiTemplates(): Promise<SavedTemplate[] | null> {
  try {
    const res = await fetch(`/api/templates?t=${Date.now()}`, {
      cache: 'no-store',
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return null;
    }
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) return null;
    return normalizeApiRecords(data as ApiTemplateRecord[]);
  } catch {
    return null;
  }
}

async function fetchManifestTemplates(): Promise<SavedTemplate[]> {
  try {
    const res = await fetch(`/templates/manifest.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      if (!text.trim().startsWith('[')) return [];
      return normalizeApiRecords(JSON.parse(text) as ApiTemplateRecord[]);
    }
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) return [];
    return normalizeApiRecords(data as ApiTemplateRecord[]);
  } catch {
    return [];
  }
}

/**
 * Fetches templates from `GET /api/templates` (Supabase on Vercel, or local dev middleware).
 * Falls back to `/templates/manifest.json` + IndexedDB if `/api/templates` is unavailable.
 */
export async function listTemplates(): Promise<SavedTemplate[]> {
  const [apiItems, localRecords] = await Promise.all([
    fetchApiTemplates(),
    getAllLocalRecords(),
  ]);

  const shared = apiItems ?? (await fetchManifestTemplates());

  const localTemplates: SavedTemplate[] = localRecords.map((rec) => ({
    id: rec.id,
    title: rec.title,
    category: rec.category === 'outgoing' ? 'outgoing' : 'incoming',
    fileName: rec.fileName,
    fileType: rec.fileType,
    mimeType: rec.mimeType,
    thumbnailUrl: rec.thumbnailUrl,
    createdAt: rec.createdAt,
    source: 'local',
  }));

  const seen = new Set<string>();
  const merged: SavedTemplate[] = [];
  for (const tpl of [...shared, ...localTemplates]) {
    if (seen.has(tpl.id)) continue;
    seen.add(tpl.id);
    merged.push(tpl);
  }

  merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return merged;
}

export interface AddTemplateInput {
  file: File;
  title: string;
  category: TemplateCategory;
  thumbnailDataUrl: string;
  adminPassword: string;
}

/**
 * Admin-only template upload via `POST /api/templates` with JSON base64 payload and
 * `x-admin-password` header. Falls back to browser IndexedDB only when `/api/templates`
 * endpoint is completely unavailable (offline/static preview). Never bypasses 401 errors.
 */
export async function addTemplate(input: AddTemplateInput): Promise<SavedTemplate> {
  const cleanTitle = input.title.trim() || input.file.name.replace(/\.[^.]+$/, '') || 'Template';
  const category: TemplateCategory = input.category === 'outgoing' ? 'outgoing' : 'incoming';
  const fileType = inferFileType(input.file.name, input.file.type);
  const mimeType = inferMimeType(input.file.name, input.file.type);
  const fileBase64 = await fileToDataUrl(input.file);

  let endpointUnavailable = false;

  try {
    const res = await fetch('/api/templates', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-password': input.adminPassword,
      },
      body: JSON.stringify({
        title: cleanTitle,
        category,
        fileName: input.file.name,
        fileType,
        fileBase64,
        thumbnailBase64: input.thumbnailDataUrl,
      }),
    });

    if (res.status === 401) {
      throw new Error('UNAUTHORIZED');
    }

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const saved = (await res.json()) as ApiTemplateRecord;
      const normalized = normalizeApiRecords([saved]);
      if (normalized.length > 0) {
        return normalized[0];
      }
    }

    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      endpointUnavailable = true;
    } else {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || `API_ERROR_${res.status}`);
    }
  } catch (err) {
    if (err instanceof Error && (err.message === 'UNAUTHORIZED' || err.message.startsWith('API_ERROR_'))) {
      throw err;
    }
    endpointUnavailable = true;
  }

  if (!endpointUnavailable) {
    throw new Error('UPLOAD_FAILED');
  }

  // Fallback to browser IndexedDB only when no backend API exists
  const fileBuffer = await input.file.arrayBuffer();
  const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const createdAt = new Date().toISOString();

  const localRecord: LocalTemplateRecord = {
    id,
    title: cleanTitle,
    category,
    fileName: input.file.name,
    fileType,
    mimeType,
    thumbnailUrl: input.thumbnailDataUrl,
    createdAt,
    fileBuffer,
  };

  await putLocalRecord(localRecord);

  return {
    id,
    title: cleanTitle,
    category,
    fileName: input.file.name,
    fileType,
    mimeType,
    thumbnailUrl: input.thumbnailDataUrl,
    createdAt,
    source: 'local',
  };
}

/**
 * Loads a fresh copy of the template file so editing & exporting never mutates the stored template.
 */
export async function loadTemplateFile(template: SavedTemplate): Promise<File> {
  if (template.source === 'shared' && template.fileUrl) {
    const res = await fetch(template.fileUrl, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Failed to fetch template file: ${res.status}`);
    }
    const blob = await res.blob();
    return new File([blob], template.fileName, {
      type: template.mimeType || blob.type || 'application/pdf',
    });
  }

  const record = await getLocalRecordById(template.id);
  if (!record) {
    throw new Error('Local template not found in IndexedDB');
  }

  return new File([record.fileBuffer], record.fileName, {
    type: record.mimeType || 'application/pdf',
  });
}

/**
 * Admin-only deletion via `DELETE /api/templates?id=...` with `x-admin-password` header,
 * or IndexedDB removal for local-only fallback templates.
 */
export async function deleteTemplate(template: SavedTemplate, adminPassword: string): Promise<void> {
  if (template.source === 'local') {
    await deleteLocalRecord(template.id);
    return;
  }

  const res = await fetch(`/api/templates?id=${encodeURIComponent(template.id)}`, {
    method: 'DELETE',
    headers: {
      'x-admin-password': adminPassword,
    },
  });

  if (res.status === 401) {
    throw new Error('UNAUTHORIZED');
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !contentType.includes('application/json')) {
    throw new Error('API_UNAVAILABLE');
  }
}
