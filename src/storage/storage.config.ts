import { LocalDisk, S3Disk, type StorageModuleOptions } from '@nestjs/storage';

/** Foto produk: JPEG/PNG/WebP, maks 5 MiB. Tipe dideteksi dari isi file, bukan dari klaim klien. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
/** Tiap foto selalu berkunci baru, jadi boleh di-cache selamanya. */
export const PHOTO_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * Disk "photos" (publik). Dev: folder lokal yang disajikan app di /photos.
 * Produksi: STORAGE_DRIVER=s3 (S3/R2/MinIO) dengan PHOTOS_CDN_URL sebagai alamat publik bucket.
 */
export function createStorageOptions(env: NodeJS.ProcessEnv = process.env): StorageModuleOptions {
  const driver = env.STORAGE_DRIVER ?? 'local';
  if (driver === 's3') {
    const bucket = env.S3_PHOTOS_BUCKET;
    const publicUrl = env.PHOTOS_CDN_URL;
    if (!bucket || !publicUrl) throw new Error('STORAGE_DRIVER=s3 butuh S3_PHOTOS_BUCKET dan PHOTOS_CDN_URL');
    return {
      default: 'photos',
      disks: {
        photos: new S3Disk({
          bucket,
          region: env.S3_REGION ?? 'auto',
          endpoint: env.S3_ENDPOINT,
          forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
          publicUrl,
        }),
      },
    };
  }
  const appUrl = (env.APP_URL ?? `http://localhost:${env.PORT ?? 3000}`).replace(/\/$/, '');
  return {
    default: 'photos',
    disks: { photos: new LocalDisk({ root: `${env.STORAGE_ROOT ?? 'storage'}/photos`, publicUrl: `${appUrl}/photos` }) },
  };
}
