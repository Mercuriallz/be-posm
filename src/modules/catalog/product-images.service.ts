import { Injectable } from '@nestjs/common';
import { InjectDisk, StorageDisk } from '@nestjs/storage';
import { ProductsService } from './products.service.js';

@Injectable()
export class ProductImagesService {
  constructor(
    private readonly products: ProductsService,
    @InjectDisk('photos') private readonly photos: StorageDisk,
  ) {}

  /** Kunci di disk dari URL publik yang dibuat disk ini; null bila URL berasal dari tempat lain (mis. diisi manual). */
  private keyOf(url: string | null): string | null {
    if (!url) return null;
    // url('') ditolak disk, jadi alamat dasar diambil dari kunci contoh.
    const probe = 'probe';
    const base = this.photos.url(probe).slice(0, -probe.length);
    return url.startsWith(base) ? url.slice(base.length) : null;
  }

  async replace(productId: string, key: string) {
    let previous: string | null = null;
    try {
      previous = this.keyOf((await this.products.get(productId)).imageUrl);
      await this.products.update(productId, { imageUrl: this.photos.url(key) });
    } catch (e) {
      // Berkas sudah tersimpan oleh interceptor: jangan tinggalkan yatim bila produk tak ada.
      await this.photos.delete(key).catch(() => undefined);
      throw e;
    }
    if (previous && previous !== key) await this.photos.delete(previous).catch(() => undefined);
    return this.products.get(productId);
  }

  async clear(productId: string) {
    const previous = this.keyOf((await this.products.get(productId)).imageUrl);
    const updated = await this.products.update(productId, { imageUrl: null });
    if (previous) await this.photos.delete(previous).catch(() => undefined);
    return updated;
  }
}
