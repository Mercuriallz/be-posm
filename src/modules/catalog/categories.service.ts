import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import type { CreateCategoryDto, UpdateCategoryDto } from './catalog.dto.js';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const data = await this.prisma.db.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
    return { data, nextCursor: null };
  }

  async get(id: string) {
    const c = await this.prisma.db.category.findUnique({ where: { id } });
    if (!c) throw AppException.notFound('Kategori tidak ditemukan');
    return c;
  }

  create(dto: CreateCategoryDto) {
    return this.prisma.db.category.create({ data: dto as any });
  }

  async update(id: string, dto: UpdateCategoryDto) {
    await this.get(id);
    return this.prisma.db.category.update({ where: { id }, data: dto });
  }

  /** Produk di kategori ini tidak ikut terhapus; mereka menjadi tanpa kategori. */
  async remove(id: string) {
    await this.get(id);
    await this.prisma.tenantTx(async (tx) => {
      await tx.product.updateMany({ where: { categoryId: id }, data: { categoryId: null } });
      await tx.category.update({ where: { id }, data: { deletedAt: new Date() } });
    });
    return { ok: true };
  }
}
