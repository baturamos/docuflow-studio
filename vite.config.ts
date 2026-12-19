import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface StoredTemplateRecord {
  id: string;
  title: string;
  fileName: string;
  storedFileName: string;
  fileUrl: string;
  fileType: 'pdf' | 'image';
  mimeType: string;
  thumbnailUrl: string;
  thumbnailFileName?: string;
  createdAt: string;
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

function safeComparePassword(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      total += buf.length;
      if (total > MAX_UPLOAD_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

function detectExtension(
  fileName: string,
  mimeType: string,
  fileTypeHint?: string
): { ext: string; fileType: 'pdf' | 'image'; mime: string } | null {
  const lower = fileName.toLowerCase();
  const mimeLower = mimeType.toLowerCase();

  if (fileTypeHint === 'pdf' || lower.endsWith('.pdf') || mimeLower === 'application/pdf') {
    return { ext: '.pdf', fileType: 'pdf', mime: 'application/pdf' };
  }
  if (lower.endsWith('.png') || mimeLower === 'image/png') {
    return { ext: '.png', fileType: 'image', mime: 'image/png' };
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || mimeLower === 'image/jpeg') {
    return { ext: '.jpg', fileType: 'image', mime: 'image/jpeg' };
  }
  if (lower.endsWith('.webp') || mimeLower === 'image/webp') {
    return { ext: '.webp', fileType: 'image', mime: 'image/webp' };
  }
  if (fileTypeHint === 'image') {
    return { ext: '.jpg', fileType: 'image', mime: 'image/jpeg' };
  }
  return null;
}

function parseDataUrl(dataUrl: string): { mime: string; ext: string; buffer: Buffer } | null {
  const match = /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const extMap: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
  };
  const ext = extMap[mime] ?? '.bin';
  return {
    mime: mime === 'image/jpg' ? 'image/jpeg' : mime,
    ext,
    buffer: Buffer.from(match[3], 'base64'),
  };
}

function templatesDevApiPlugin(adminPassword?: string): Plugin {
  const templatesDir = path.resolve(process.cwd(), 'public', 'templates');
  const manifestPath = path.join(templatesDir, 'manifest.json');

  function verifyDevAdmin(provided: string): boolean {
    // If ADMIN_PASSWORD is set in local .env, strictly enforce it.
    if (adminPassword && adminPassword.trim().length > 0) {
      return Boolean(provided) && safeComparePassword(provided, adminPassword);
    }
    // Local dev fallback when .env is not configured: allow any non-empty password
    return provided.trim().length > 0;
  }

  function getHeaderPassword(req: IncomingMessage): string {
    const val = req.headers['x-admin-password'];
    return Array.isArray(val) ? val[0] || '' : val || '';
  }

  async function ensureStorage(): Promise<void> {
    await fs.mkdir(templatesDir, { recursive: true });
    try {
      await fs.access(manifestPath);
    } catch {
      await fs.writeFile(manifestPath, '[]\n', 'utf-8');
    }
  }

  async function readManifest(): Promise<StoredTemplateRecord[]> {
    await ensureStorage();
    try {
      const raw = await fs.readFile(manifestPath, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as StoredTemplateRecord[]) : [];
    } catch {
      return [];
    }
  }

  async function writeManifest(items: StoredTemplateRecord[]): Promise<void> {
    await ensureStorage();
    await fs.writeFile(manifestPath, `${JSON.stringify(items, null, 2)}\n`, 'utf-8');
  }

  async function safeUnlinkInTemplatesDir(fileName: string | undefined): Promise<void> {
    if (!fileName) return;
    const base = path.basename(fileName);
    const fullPath = path.resolve(templatesDir, base);
    if (!fullPath.startsWith(templatesDir + path.sep)) return;
    try {
      await fs.unlink(fullPath);
    } catch {
      // Ignore ENOENT
    }
  }

  return {
    name: 'docuflow-templates-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        const parsedUrl = new URL(rawUrl, 'http://localhost');
        const pathname = parsedUrl.pathname;

        const isAdminCheck = pathname === '/api/admin-check';
        const isTemplatesApi = pathname === '/api/templates' || pathname.startsWith('/api/templates/');

        if (!isAdminCheck && !isTemplatesApi) {
          next();
          return;
        }

        try {
          // POST /api/admin-check -> verify admin password in local dev
          if (isAdminCheck) {
            if (req.method !== 'POST') {
              sendJson(res, 405, { ok: false, error: 'Method not allowed' });
              return;
            }
            const bodyBuf = await readRequestBody(req);
            let password = '';
            try {
              const json = JSON.parse(bodyBuf.toString('utf-8')) as { password?: string };
              password = typeof json.password === 'string' ? json.password : '';
            } catch {
              password = '';
            }
            const ok = verifyDevAdmin(password);
            sendJson(res, 200, { ok });
            return;
          }

          // GET /api/templates -> list shared templates from public/templates/manifest.json
          if (req.method === 'GET' && pathname === '/api/templates') {
            const items = await readManifest();
            sendJson(res, 200, items);
            return;
          }

          // POST /api/templates -> admin-only save uploaded PDF/image + thumbnail
          if (req.method === 'POST' && pathname === '/api/templates') {
            if (!verifyDevAdmin(getHeaderPassword(req))) {
              sendJson(res, 401, { error: 'Unauthorized' });
              return;
            }

            const headerVal = req.headers['content-type'];
            const contentType = Array.isArray(headerVal) ? headerVal[0] || '' : headerVal || '';
            const bodyBuffer = await readRequestBody(req);

            let title = '';
            let originalFileName = '';
            let mimeType = '';
            let fileTypeHint = '';
            let fileBuffer: Buffer | null = null;
            let thumbnailBase64 = '';

            if (contentType.includes('multipart/form-data')) {
              const formData = await new Response(new Uint8Array(bodyBuffer), {
                headers: { 'content-type': contentType },
              }).formData();

              const fileField = formData.get('file');
              const titleField = formData.get('title');
              const thumbField = formData.get('thumbnailBase64') || formData.get('thumbnailDataUrl');

              if (typeof titleField === 'string') title = titleField.trim();
              if (typeof thumbField === 'string') thumbnailBase64 = thumbField.trim();
              if (fileField && typeof fileField !== 'string') {
                originalFileName = fileField.name || 'template';
                mimeType = fileField.type || '';
                fileBuffer = Buffer.from(await fileField.arrayBuffer());
              }
            } else if (contentType.includes('application/json')) {
              const json = JSON.parse(bodyBuffer.toString('utf-8')) as {
                title?: string;
                fileName?: string;
                fileType?: string;
                mimeType?: string;
                file?: string;
                fileBase64?: string;
                thumbnailBase64?: string;
                thumbnailDataUrl?: string;
              };
              title = (json.title || '').trim();
              originalFileName = (json.fileName || 'template').trim();
              mimeType = (json.mimeType || '').trim();
              fileTypeHint = (json.fileType || '').trim();
              thumbnailBase64 = (json.thumbnailBase64 || json.thumbnailDataUrl || '').trim();

              const rawFile = json.fileBase64 || json.file || '';
              if (rawFile.startsWith('data:')) {
                const parsed = parseDataUrl(rawFile);
                if (parsed) {
                  fileBuffer = parsed.buffer;
                  if (!mimeType) mimeType = parsed.mime;
                }
              } else if (rawFile) {
                fileBuffer = Buffer.from(rawFile, 'base64');
              }
            } else {
              sendJson(res, 415, { error: 'Unsupported Content-Type' });
              return;
            }

            if (!fileBuffer || fileBuffer.length === 0) {
              sendJson(res, 400, { error: 'Missing file payload' });
              return;
            }

            const detected = detectExtension(originalFileName, mimeType, fileTypeHint);
            if (!detected) {
              sendJson(res, 400, { error: 'Only PDF, JPG, PNG, and WebP files are supported' });
              return;
            }

            await ensureStorage();

            const id = `tpl-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
            const storedFileName = `${id}${detected.ext}`;
            await fs.writeFile(path.join(templatesDir, storedFileName), fileBuffer);

            let thumbnailUrl = '';
            let thumbnailFileName: string | undefined;
            if (thumbnailBase64) {
              const parsedThumb = parseDataUrl(thumbnailBase64);
              if (parsedThumb) {
                thumbnailFileName = `${id}-thumb${parsedThumb.ext}`;
                await fs.writeFile(path.join(templatesDir, thumbnailFileName), parsedThumb.buffer);
                thumbnailUrl = `/templates/${thumbnailFileName}`;
              } else {
                thumbnailFileName = `${id}-thumb.jpg`;
                await fs.writeFile(
                  path.join(templatesDir, thumbnailFileName),
                  Buffer.from(thumbnailBase64, 'base64')
                );
                thumbnailUrl = `/templates/${thumbnailFileName}`;
              }
            }

            const fallbackTitle = originalFileName.replace(/\.[^.]+$/, '') || 'Template';
            const record: StoredTemplateRecord = {
              id,
              title: title || fallbackTitle,
              fileName: originalFileName.includes('.') ? originalFileName : `${fallbackTitle}${detected.ext}`,
              storedFileName,
              fileUrl: `/templates/${storedFileName}`,
              fileType: detected.fileType,
              mimeType: detected.mime,
              thumbnailUrl,
              thumbnailFileName,
              createdAt: new Date().toISOString(),
            };

            const manifest = await readManifest();
            manifest.unshift(record);
            await writeManifest(manifest);

            sendJson(res, 201, record);
            return;
          }

          // DELETE /api/templates?id=... (or /api/templates/:id) -> admin-only delete
          if (req.method === 'DELETE' && isTemplatesApi) {
            if (!verifyDevAdmin(getHeaderPassword(req))) {
              sendJson(res, 401, { error: 'Unauthorized' });
              return;
            }

            const queryId = parsedUrl.searchParams.get('id') || '';
            const pathId = pathname.startsWith('/api/templates/')
              ? decodeURIComponent(pathname.slice('/api/templates/'.length))
              : '';
            const id = (queryId || pathId).trim();

            if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) {
              sendJson(res, 400, { error: 'Invalid template id' });
              return;
            }

            const manifest = await readManifest();
            const target = manifest.find((item) => item.id === id);
            if (!target) {
              sendJson(res, 404, { error: 'Template not found' });
              return;
            }

            const remaining = manifest.filter((item) => item.id !== id);
            await writeManifest(remaining);

            await safeUnlinkInTemplatesDir(target.storedFileName);
            await safeUnlinkInTemplatesDir(target.thumbnailFileName);

            sendJson(res, 200, { ok: true, id });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed' });
        } catch (err) {
          console.error('[docuflow-templates-dev-api] Error:', err);
          sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' });
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const adminPassword = env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD;

  return {
    plugins: [react(), templatesDevApiPlugin(adminPassword)],
    optimizeDeps: {
      exclude: ['pdfjs-dist'],
    },
    build: {
      target: 'es2022',
    },
  };
});
