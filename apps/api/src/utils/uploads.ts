import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import {
  ERROR_CODES,
  UPLOAD_CATEGORIES,
  type UploadCategory,
} from '@librarypilot/shared';
import { AppError } from './errors.js';

const uuidSchema = z.string().uuid();
const safeFilenameSchema = z
  .string()
  .regex(/^[a-f0-9-]{36}\.(png|jpg|webp)$/, 'Invalid filename');

export interface DetectedImageFormat {
  ext: 'png' | 'jpg' | 'webp';
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
}

/**
 * Inspects actual binary magic bytes rather than trusting file extension or Content-Type.
 */
export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }

  return null;
}

export interface StoredUpload {
  relativePath: string;
  publicUrl: string;
  mime: string;
  sizeBytes: number;
}

export interface TenantFileStorage {
  saveTenantImage(params: {
    tenantId: string;
    category: UploadCategory;
    buffer: Buffer;
  }): Promise<StoredUpload>;
}

export class LocalTenantFileStorage implements TenantFileStorage {
  private readonly rootDir: string;

  constructor(uploadDir: string) {
    this.rootDir = path.resolve(uploadDir);
  }

  async saveTenantImage(params: {
    tenantId: string;
    category: UploadCategory;
    buffer: Buffer;
  }): Promise<StoredUpload> {
    if (!uuidSchema.safeParse(params.tenantId).success) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid tenant ID');
    }
    if (!UPLOAD_CATEGORIES.includes(params.category)) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Unsupported upload category');
    }

    const detected = detectImageFormat(params.buffer);
    if (!detected) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Unsupported image file. Only valid PNG, JPEG, and WEBP images are allowed.',
      );
    }

    const targetDir = path.resolve(this.rootDir, 'tenants', params.tenantId, params.category);
    const relativeToRoot = path.relative(this.rootDir, targetDir);
    if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid storage path');
    }

    await fs.mkdir(targetDir, { recursive: true });
    const filename = `${randomUUID()}.${detected.ext}`;
    const fullPath = path.join(targetDir, filename);
    await fs.writeFile(fullPath, params.buffer);

    return {
      relativePath: path.posix.join('tenants', params.tenantId, params.category, filename),
      publicUrl: `/api/v1/uploads/tenants/${params.tenantId}/${params.category}/${filename}`,
      mime: detected.mime,
      sizeBytes: params.buffer.length,
    };
  }
}

export function createUploadsRouter(uploadDir: string): Router {
  const router = Router();
  const resolvedRoot = path.resolve(uploadDir);

  router.get('/tenants/:tenantId/:category/:filename', async (req, res, next) => {
    try {
      const { tenantId, category, filename } = req.params;
      if (
        !uuidSchema.safeParse(tenantId).success ||
        !UPLOAD_CATEGORIES.includes(category as UploadCategory) ||
        !safeFilenameSchema.safeParse(filename).success
      ) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'File not found');
      }

      const filePath = path.resolve(resolvedRoot, 'tenants', tenantId, category, filename);
      const rel = path.relative(resolvedRoot, filePath);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new AppError(404, ERROR_CODES.NOT_FOUND, 'File not found');
      }

      await fs.access(filePath);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        next(new AppError(404, ERROR_CODES.NOT_FOUND, 'File not found'));
        return;
      }
      next(err);
    }
  });

  return router;
}
