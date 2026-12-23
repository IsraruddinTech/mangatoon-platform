import { createReadStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';
import { getSafeUploadContentType, resolveSafeUploadPath } from './serverUpload.ts';

export type StorageProviderKind = 'local' | 'gcs';

export interface StoredImageResult {
  url: string;
  objectKey: string;
  provider: StorageProviderKind;
}

export interface ResolvedImageStream {
  contentType: string;
  stream: NodeJS.ReadableStream;
}

export interface ImageStorageProvider {
  readonly name: StorageProviderKind;
  saveImage(params: {
    buffer: Buffer;
    filename: string;
    contentType: string;
  }): Promise<StoredImageResult>;
  readImage(filename: string): Promise<ResolvedImageStream | null>;
  extractManagedFilename(imageUrl: string): string | null;
  deleteByUrl(imageUrl: string): Promise<boolean>;
}

function isSafeFlatImageFilename(filename: string): boolean {
  if (!filename) return false;
  const sanitized = path.basename(filename);
  if (sanitized !== filename || sanitized.includes('..') || sanitized.includes('/') || sanitized.includes('\\')) {
    return false;
  }
  return Boolean(getSafeUploadContentType(sanitized));
}

export class LocalImageStorage implements ImageStorageProvider {
  readonly name: StorageProviderKind = 'local';
  private readonly baseDir: string;

  constructor(baseDir: string = path.resolve(process.cwd(), 'uploads')) {
    this.baseDir = path.resolve(baseDir);
  }

  async saveImage(params: {
    buffer: Buffer;
    filename: string;
    contentType: string;
  }): Promise<StoredImageResult> {
    const safePath = resolveSafeUploadPath(this.baseDir, params.filename);
    if (!safePath) {
      throw new Error('Nama file tidak aman.');
    }
    await fs.mkdir(this.baseDir, { recursive: true });
    await fs.writeFile(safePath, params.buffer);
    return {
      url: `/uploads/${params.filename}`,
      objectKey: params.filename,
      provider: 'local',
    };
  }

  async readImage(filename: string): Promise<ResolvedImageStream | null> {
    const contentType = getSafeUploadContentType(filename);
    const safePath = resolveSafeUploadPath(this.baseDir, filename);
    if (!contentType || !safePath || !existsSync(safePath)) {
      return null;
    }
    return {
      contentType,
      stream: createReadStream(safePath),
    };
  }

  extractManagedFilename(imageUrl: string): string | null {
    if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/')) {
      return null;
    }
    const candidate = imageUrl.slice('/uploads/'.length);
    return isSafeFlatImageFilename(candidate) ? candidate : null;
  }

  async deleteByUrl(imageUrl: string): Promise<boolean> {
    const filename = this.extractManagedFilename(imageUrl);
    if (!filename) return false;
    const safePath = resolveSafeUploadPath(this.baseDir, filename);
    if (!safePath) return false;
    try {
      await fs.unlink(safePath);
      return true;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return false;
      }
      throw err;
    }
  }
}

export interface GcsStorageOptions {
  bucketName: string;
  prefix?: string;
  publicBaseUrl?: string;
  localFallbackDir?: string;
  storageClient?: Storage;
}

export class GcsImageStorage implements ImageStorageProvider {
  readonly name: StorageProviderKind = 'gcs';
  private readonly bucketName: string;
  private readonly prefix: string;
  private readonly publicBaseUrl: string | null;
  private readonly localFallback: LocalImageStorage | null;
  private client: Storage | null;

  constructor(options: GcsStorageOptions) {
    this.bucketName = options.bucketName.trim();
    const cleanedPrefix = (options.prefix || 'uploads')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.\./g, '');
    this.prefix = cleanedPrefix || 'uploads';
    const rawBase = (options.publicBaseUrl || '').trim().replace(/\/+$/g, '');
    this.publicBaseUrl = rawBase || null;
    this.localFallback = options.localFallbackDir
      ? new LocalImageStorage(options.localFallbackDir)
      : null;
    this.client = options.storageClient ?? null;
  }

  private getClient(): Storage {
    if (!this.client) {
      // Uses Application Default Credentials (Cloud Run Service Account IAM) — no hardcoded keys
      this.client = new Storage();
    }
    return this.client;
  }

  private buildObjectKey(filename: string): string {
    return `${this.prefix}/${filename}`;
  }

  async saveImage(params: {
    buffer: Buffer;
    filename: string;
    contentType: string;
  }): Promise<StoredImageResult> {
    if (!isSafeFlatImageFilename(params.filename)) {
      throw new Error('Nama file tidak aman.');
    }
    const objectKey = this.buildObjectKey(params.filename);
    const file = this.getClient().bucket(this.bucketName).file(objectKey);

    await file.save(params.buffer, {
      resumable: false,
      contentType: params.contentType,
      metadata: {
        cacheControl: 'public, max-age=86400',
      },
    });

    const url = this.publicBaseUrl
      ? `${this.publicBaseUrl}/${objectKey}`
      : `/uploads/${params.filename}`;

    return {
      url,
      objectKey,
      provider: 'gcs',
    };
  }

  async readImage(filename: string): Promise<ResolvedImageStream | null> {
    const contentType = getSafeUploadContentType(filename);
    if (!contentType || !isSafeFlatImageFilename(filename)) {
      return null;
    }

    const objectKey = this.buildObjectKey(filename);
    const file = this.getClient().bucket(this.bucketName).file(objectKey);
    const [exists] = await file.exists();
    if (exists) {
      return {
        contentType,
        stream: file.createReadStream(),
      };
    }

    // Preserve seamless read compatibility for any legacy local uploads during migration
    if (this.localFallback) {
      return this.localFallback.readImage(filename);
    }
    return null;
  }

  extractManagedFilename(imageUrl: string): string | null {
    if (typeof imageUrl !== 'string') return null;
    if (imageUrl.startsWith('/uploads/')) {
      const candidate = imageUrl.slice('/uploads/'.length);
      return isSafeFlatImageFilename(candidate) ? candidate : null;
    }
    if (this.publicBaseUrl) {
      const expectedPrefix = `${this.publicBaseUrl}/${this.prefix}/`;
      if (imageUrl.startsWith(expectedPrefix)) {
        const candidate = imageUrl.slice(expectedPrefix.length);
        return isSafeFlatImageFilename(candidate) ? candidate : null;
      }
    }
    return null;
  }

  async deleteByUrl(imageUrl: string): Promise<boolean> {
    const filename = this.extractManagedFilename(imageUrl);
    if (!filename) return false;
    const objectKey = this.buildObjectKey(filename);
    await this.getClient()
      .bucket(this.bucketName)
      .file(objectKey)
      .delete({ ignoreNotFound: true });
    return true;
  }
}

export function createImageStorage(
  env: Record<string, string | undefined> = process.env,
): ImageStorageProvider {
  const bucketName = (env['GCS_BUCKET_NAME'] || '').trim();
  if (bucketName.length > 0) {
    return new GcsImageStorage({
      bucketName,
      prefix: env['GCS_UPLOAD_PREFIX'] || 'uploads',
      publicBaseUrl: env['GCS_PUBLIC_BASE_URL'],
      localFallbackDir: path.resolve(process.cwd(), 'uploads'),
    });
  }
  return new LocalImageStorage(path.resolve(process.cwd(), 'uploads'));
}

export const imageStorage: ImageStorageProvider = createImageStorage(process.env);

export function getStorageConfigSummary(
  env: Record<string, string | undefined> = process.env,
): {
  provider: StorageProviderKind;
  bucketConfigured: boolean;
  publicBaseUrlConfigured: boolean;
} {
  const bucketConfigured = Boolean((env['GCS_BUCKET_NAME'] || '').trim());
  const publicBaseUrlConfigured = Boolean((env['GCS_PUBLIC_BASE_URL'] || '').trim());
  return {
    provider: bucketConfigured ? 'gcs' : 'local',
    bucketConfigured,
    publicBaseUrlConfigured,
  };
}
