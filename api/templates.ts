import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '25mb',
    },
  },
};

const STORAGE_BUCKET = 'templates';

interface DbTemplateRow {
  id: string;
  title: string;
  category?: 'incoming' | 'outgoing' | null;
  file_name: string;
  file_type: 'pdf' | 'image';
  file_url: string;
  storage_path?: string | null;
  thumbnail_url?: string | null;
  created_at: string;
}

interface PostTemplateBody {
  title?: string;
  category?: 'incoming' | 'outgoing';
  fileName?: string;
  fileType?: 'pdf' | 'image';
  fileBase64?: string;
  thumbnailBase64?: string;
}

function safeComparePassword(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function isAuthorizedAdmin(req: VercelRequest): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || expected.trim().length === 0) {
    return false;
  }
  const headerVal = req.headers['x-admin-password'];
  const provided = Array.isArray(headerVal) ? headerVal[0] || '' : headerVal || '';
  if (!provided) return false;
  return safeComparePassword(provided, expected);
}

function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured');
  }
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function parseJsonBody(body: unknown): PostTemplateBody {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as PostTemplateBody;
    } catch {
      return {};
    }
  }
  if (typeof body === 'object') {
    return body as PostTemplateBody;
  }
  return {};
}

function decodeBase64Payload(raw: string): { buffer: Buffer; mimeFromDataUrl?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(trimmed);
  if (dataUrlMatch) {
    return {
      mimeFromDataUrl: dataUrlMatch[1].toLowerCase(),
      buffer: Buffer.from(dataUrlMatch[2], 'base64'),
    };
  }
  return {
    buffer: Buffer.from(trimmed, 'base64'),
  };
}

function resolveFileMetadata(
  fileName: string,
  fileType: 'pdf' | 'image',
  mimeFromDataUrl?: string
): { ext: string; mimeType: string; normalizedFileType: 'pdf' | 'image' } {
  const lower = fileName.toLowerCase();
  const mimeLower = (mimeFromDataUrl || '').toLowerCase();

  if (fileType === 'pdf' || lower.endsWith('.pdf') || mimeLower === 'application/pdf') {
    return { ext: '.pdf', mimeType: 'application/pdf', normalizedFileType: 'pdf' };
  }
  if (lower.endsWith('.png') || mimeLower === 'image/png') {
    return { ext: '.png', mimeType: 'image/png', normalizedFileType: 'image' };
  }
  if (lower.endsWith('.webp') || mimeLower === 'image/webp') {
    return { ext: '.webp', mimeType: 'image/webp', normalizedFileType: 'image' };
  }
  return { ext: '.jpg', mimeType: 'image/jpeg', normalizedFileType: 'image' };
}

function inferMimeFromFileName(fileName: string, fileType: 'pdf' | 'image'): string {
  const lower = fileName.toLowerCase();
  if (fileType === 'pdf' || lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function extractBucketPathFromPublicUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = url.slice(idx + marker.length).split('?')[0];
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

function toClientTemplate(row: DbTemplateRow) {
  return {
    id: row.id,
    title: row.title,
    category: row.category === 'outgoing' ? 'outgoing' : 'incoming',
    fileName: row.file_name,
    fileType: row.file_type,
    mimeType: inferMimeFromFileName(row.file_name, row.file_type),
    fileUrl: row.file_url,
    thumbnailUrl: row.thumbnail_url || '',
    createdAt: row.created_at,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  try {
    const supabase = getSupabaseAdmin();

    // GET /api/templates -> Public read of all templates ordered by newest first
    if (req.method === 'GET') {
      const { data, error } = await supabase
        .from('templates')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('[api/templates] GET error:', error);
        res.status(500).json({ error: error.message });
        return;
      }

      const items = ((data as DbTemplateRow[] | null) ?? []).map(toClientTemplate);
      res.status(200).json(items);
      return;
    }

    // POST /api/templates -> Admin-only upload to Supabase Storage + insert into public.templates
    if (req.method === 'POST') {
      if (!isAuthorizedAdmin(req)) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const body = parseJsonBody(req.body);
      const title = (body.title || '').trim();
      const category = body.category === 'outgoing' ? 'outgoing' : 'incoming';
      const fileName = (body.fileName || '').trim();
      const fileType = body.fileType;
      const rawFileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
      const rawThumbBase64 = typeof body.thumbnailBase64 === 'string' ? body.thumbnailBase64 : '';

      if (!fileName || !rawFileBase64 || (fileType !== 'pdf' && fileType !== 'image')) {
        res.status(400).json({
          error: 'Missing or invalid required fields (fileName, fileType, fileBase64)',
        });
        return;
      }

      const decodedFile = decodeBase64Payload(rawFileBase64);
      if (!decodedFile || decodedFile.buffer.length === 0) {
        res.status(400).json({ error: 'Invalid fileBase64 payload' });
        return;
      }

      const meta = resolveFileMetadata(fileName, fileType, decodedFile.mimeFromDataUrl);
      const uniqueKey = `tpl-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
      const storagePath = `files/${uniqueKey}${meta.ext}`;

      const { error: uploadErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, decodedFile.buffer, {
          contentType: meta.mimeType,
          upsert: false,
        });

      if (uploadErr) {
        console.error('[api/templates] Storage upload error:', uploadErr);
        res.status(500).json({ error: uploadErr.message });
        return;
      }

      const { data: fileUrlData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(storagePath);
      const fileUrl = fileUrlData.publicUrl;

      let thumbnailUrl = '';
      if (rawThumbBase64) {
        const decodedThumb = decodeBase64Payload(rawThumbBase64);
        if (decodedThumb && decodedThumb.buffer.length > 0) {
          const thumbMime = decodedThumb.mimeFromDataUrl || 'image/jpeg';
          const thumbExt =
            thumbMime === 'image/png' ? '.png' : thumbMime === 'image/webp' ? '.webp' : '.jpg';
          const thumbPath = `thumbnails/${uniqueKey}-thumb${thumbExt}`;
          const { error: thumbUploadErr } = await supabase.storage
            .from(STORAGE_BUCKET)
            .upload(thumbPath, decodedThumb.buffer, {
              contentType: thumbMime,
              upsert: false,
            });

          if (!thumbUploadErr) {
            const { data: thumbUrlData } = supabase.storage
              .from(STORAGE_BUCKET)
              .getPublicUrl(thumbPath);
            thumbnailUrl = thumbUrlData.publicUrl;
          } else {
            console.warn('[api/templates] Thumbnail upload warning:', thumbUploadErr);
          }
        }
      }

      const fallbackTitle = fileName.replace(/\.[^.]+$/, '') || 'Template';
      const normalizedFileName = fileName.includes('.') ? fileName : `${fallbackTitle}${meta.ext}`;

      const { data: inserted, error: insertErr } = await supabase
        .from('templates')
        .insert({
          title: title || fallbackTitle,
          category,
          file_name: normalizedFileName,
          file_type: meta.normalizedFileType,
          file_url: fileUrl,
          storage_path: storagePath,
          thumbnail_url: thumbnailUrl,
        })
        .select('*')
        .single();

      if (insertErr || !inserted) {
        // Clean up uploaded file if DB insert failed
        await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
        console.error('[api/templates] DB insert error:', insertErr);
        res.status(500).json({ error: insertErr?.message || 'Failed to insert template record' });
        return;
      }

      res.status(201).json(toClientTemplate(inserted as DbTemplateRow));
      return;
    }

    // DELETE /api/templates?id=... -> Admin-only delete from Storage + public.templates
    if (req.method === 'DELETE') {
      if (!isAuthorizedAdmin(req)) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const rawId = req.query.id;
      const id = (Array.isArray(rawId) ? rawId[0] : rawId || '').trim();
      if (!id) {
        res.status(400).json({ error: 'Missing required query parameter: id' });
        return;
      }

      const { data: existing, error: fetchErr } = await supabase
        .from('templates')
        .select('id, storage_path, file_url, thumbnail_url')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr) {
        console.error('[api/templates] DELETE fetch error:', fetchErr);
        res.status(500).json({ error: fetchErr.message });
        return;
      }

      if (!existing) {
        res.status(404).json({ error: 'Template not found' });
        return;
      }

      const row = existing as Pick<DbTemplateRow, 'id' | 'storage_path' | 'file_url' | 'thumbnail_url'>;
      const pathsToRemove = new Set<string>();
      const primaryPath = row.storage_path || extractBucketPathFromPublicUrl(row.file_url);
      if (primaryPath) pathsToRemove.add(primaryPath);
      const thumbPath = extractBucketPathFromPublicUrl(row.thumbnail_url);
      if (thumbPath) pathsToRemove.add(thumbPath);

      if (pathsToRemove.size > 0) {
        const { error: removeStorageErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .remove(Array.from(pathsToRemove));
        if (removeStorageErr) {
          console.warn('[api/templates] Storage remove warning:', removeStorageErr);
        }
      }

      const { error: deleteErr } = await supabase.from('templates').delete().eq('id', id);
      if (deleteErr) {
        console.error('[api/templates] DB delete error:', deleteErr);
        res.status(500).json({ error: deleteErr.message });
        return;
      }

      res.status(200).json({ ok: true, id });
      return;
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[api/templates] Unexpected error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
}
