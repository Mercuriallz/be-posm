import { BadRequestException, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { InjectDisk, serveFile, StorageDisk, uploadToDisk, type StoredUpload } from '@nestjs/storage';
import type { Request, Response } from 'express';
import { Role } from '../../generated/prisma/client.js';
import { Public, Roles } from '../../common/auth/decorators.js';
import { MAX_PHOTO_SIZE, PHOTO_CACHE_CONTROL, PHOTO_TYPES } from '../../storage/storage.config.js';
import { ProductImagesService } from './product-images.service.js';

@ApiTags('Katalog') @ApiBearerAuth()
@Controller('products/:id/image')
export class ProductImagesController {
  constructor(private readonly s: ProductImagesService) {}

  /** Unggah/ganti foto produk (multipart, field `image`; JPEG/PNG/WebP maks 5 MiB). Hanya owner. */
  @Post() @Roles(Role.OWNER)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['image'], properties: { image: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(
    FileInterceptor('image', {
      storage: uploadToDisk({ disk: 'photos', contentTypes: PHOTO_TYPES, cacheControl: PHOTO_CACHE_CONTROL }),
      limits: { fileSize: MAX_PHOTO_SIZE, files: 1 },
    }),
  )
  upload(@Param('id', new ParseUUIDPipe()) id: string, @UploadedFile() file: StoredUpload | undefined) {
    if (!file) throw new BadRequestException('Lampirkan gambar sebagai field "image"');
    return this.s.replace(id, file.key);
  }

  @Delete() @Roles(Role.OWNER)
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.s.clear(id);
  }
}

/** Hanya untuk dev (STORAGE_DRIVER=local): di produksi CDN yang menyajikan bucket. Kunci foto berupa UUID acak. */
@ApiTags('Katalog')
@Controller('photos')
export class PhotosController {
  constructor(@InjectDisk('photos') private readonly photos: StorageDisk) {}

  @Public() @Get(':file')
  serve(@Param('file') file: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return serveFile(this.photos, file, { req, res, disposition: 'inline' });
  }
}
