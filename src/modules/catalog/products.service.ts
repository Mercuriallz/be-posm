import { assertOutletAccess } from '../../common/auth/outlet-access.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { toPage } from '../../common/pagination.js';
import type {
  CreateProductDto, CreateVariantDto, OutletPriceDto, ProductListQuery, UpdateProductDto, UpdateVariantDto,
} from './catalog.dto.js';

const active = { where: { deletedAt: null } };
const detail = {
  variants: { ...active, orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }] },
  modifierGroups: {
    ...active,
    orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }],
    include: {
      group: {
        include: { options: { ...active, orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }] } },
      },
    },
  },
  outletPrices: active,
} satisfies Prisma.ProductInclude;

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: ProductListQuery) {
    const where: Prisma.ProductWhereInput = {
      ...(q.categoryId && { categoryId: q.categoryId }),
      ...(q.isActive !== undefined && { isActive: q.isActive }),
      ...(q.q && {
        OR: [
          { name: { contains: q.q, mode: 'insensitive' } },
          { sku: q.q },
          { barcode: q.q },
          { variants: { some: { deletedAt: null, OR: [{ sku: q.q }, { barcode: q.q }] } } },
        ],
      }),
    };
    const rows = await this.prisma.db.product.findMany({
      where,
      include: { variants: { ...active, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      take: q.limit + 1,
      orderBy: { id: 'asc' },
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    return toPage(rows, q.limit);
  }

  async get(id: string) {
    const p = await this.prisma.db.product.findUnique({ where: { id }, include: detail });
    if (!p) throw AppException.notFound('Produk tidak ditemukan');
    return p;
  }

  async create(dto: CreateProductDto) {
    if (dto.categoryId) await this.assertCategory(dto.categoryId);
    if (dto.modifierGroupIds?.length) await this.assertGroups(dto.modifierGroupIds);
    try {
      const id = await this.prisma.tenantTx(async (tx) => {
        const p = await tx.product.create({
          data: {
            name: dto.name, categoryId: dto.categoryId, description: dto.description, sku: dto.sku,
            barcode: dto.barcode, price: dto.price, cost: dto.cost ?? 0, imageUrl: dto.imageUrl,
            isActive: dto.isActive ?? true,
          } as any,
        });
        if (dto.variants?.length) {
          await tx.variant.createMany({
            data: dto.variants.map((v, i) => ({
              productId: p.id, name: v.name, sku: v.sku, barcode: v.barcode, price: v.price, cost: v.cost,
              sortOrder: v.sortOrder ?? i,
            })) as any,
          });
        }
        if (dto.modifierGroupIds?.length) {
          await tx.productModifierGroup.createMany({
            data: dto.modifierGroupIds.map((groupId, i) => ({ productId: p.id, groupId, sortOrder: i })) as any,
          });
        }
        return p.id;
      });
      return this.get(id);
    } catch (e) {
      throw this.mapUnique(e);
    }
  }

  async update(id: string, dto: UpdateProductDto) {
    await this.get(id);
    if (dto.categoryId) await this.assertCategory(dto.categoryId);
    try {
      await this.prisma.db.product.update({ where: { id }, data: dto });
    } catch (e) {
      throw this.mapUnique(e);
    }
    return this.get(id);
  }

  async remove(id: string) {
    await this.get(id);
    const now = new Date();
    await this.prisma.tenantTx(async (tx) => {
      await tx.variant.updateMany({ where: { productId: id }, data: { deletedAt: now } });
      await tx.outletPrice.deleteMany({ where: { productId: id } });
      await tx.productModifierGroup.deleteMany({ where: { productId: id } });
      await tx.product.update({ where: { id }, data: { deletedAt: now } });
    });
    return { ok: true };
  }

  // ---- Varian
  async listVariants(productId: string) {
    await this.get(productId);
    return this.prisma.db.variant.findMany({ where: { productId }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  }

  async addVariant(productId: string, dto: CreateVariantDto) {
    await this.get(productId);
    try {
      return await this.prisma.db.variant.create({ data: { ...dto, productId, sortOrder: dto.sortOrder ?? 0 } as any });
    } catch (e) {
      throw this.mapUnique(e);
    }
  }

  async updateVariant(productId: string, variantId: string, dto: UpdateVariantDto) {
    await this.findVariant(productId, variantId);
    try {
      return await this.prisma.db.variant.update({ where: { id: variantId }, data: dto });
    } catch (e) {
      throw this.mapUnique(e);
    }
  }

  async removeVariant(productId: string, variantId: string) {
    await this.findVariant(productId, variantId);
    await this.prisma.tenantTx(async (tx) => {
      await tx.outletPrice.deleteMany({ where: { variantId } });
      await tx.variant.update({ where: { id: variantId }, data: { deletedAt: new Date() } });
    });
    return { ok: true };
  }

  // ---- Modifier yang dipakai produk
  async setModifierGroups(productId: string, groupIds: string[]) {
    await this.get(productId);
    if (new Set(groupIds).size !== groupIds.length) {
      throw AppException.badRequest(ErrorCode.MODIFIER_GROUP_INVALID, 'Grup modifier tidak boleh dobel');
    }
    await this.assertGroups(groupIds);
    await this.prisma.tenantTx(async (tx) => {
      await tx.productModifierGroup.deleteMany({ where: { productId } });
      if (groupIds.length) {
        await tx.productModifierGroup.createMany({
          data: groupIds.map((groupId, i) => ({ productId, groupId, sortOrder: i })) as any,
        });
      }
    });
    return this.get(productId);
  }

  // ---- Harga & ketersediaan per outlet (replace seluruh daftar)
  async setOutletPrices(productId: string, rows: OutletPriceDto[]) {
    const product = await this.get(productId);
    const keys = new Set<string>();
    for (const r of rows) {
      const k = `${r.outletId}:${r.variantId ?? ''}`;
      if (keys.has(k)) {
        throw AppException.badRequest(ErrorCode.OUTLET_PRICE_INVALID, 'Satu outlet hanya boleh punya satu harga per produk/varian');
      }
      keys.add(k);
      if (r.variantId && !product.variants.some((v) => v.id === r.variantId)) {
        throw AppException.badRequest(ErrorCode.OUTLET_PRICE_INVALID, 'Varian bukan milik produk ini');
      }
    }
    const outletIds = [...new Set(rows.map((r) => r.outletId))];
    if (outletIds.length) {
      const found = await this.prisma.db.outlet.count({ where: { id: { in: outletIds } } });
      if (found !== outletIds.length) {
        throw AppException.badRequest(ErrorCode.OUTLET_PRICE_INVALID, 'Ada outlet yang tidak ditemukan');
      }
    }
    await this.prisma.tenantTx(async (tx) => {
      // Hapus lunak (bukan deleteMany) supaya perangkat menerima tombstone lewat /sync/pull.
      await tx.outletPrice.updateMany({ where: { productId }, data: { deletedAt: new Date() } });
      if (rows.length) {
        await tx.outletPrice.createMany({
          data: rows.map((r) => ({
            productId, outletId: r.outletId, variantId: r.variantId ?? null,
            price: r.price ?? null, isAvailable: r.isAvailable ?? true,
          })) as any,
        });
      }
    });
    return this.get(productId);
  }

  /**
   * "Tandai habis" / "tersedia lagi" dari kasir: hanya mengubah ketersediaan produk (semua varian) di satu outlet,
   * harga khusus outlet tetap. Mengembalikan barisnya supaya perangkat bisa langsung menerapkan.
   */
  async setAvailability(user: AuthUser, productId: string, outletId: string, isAvailable: boolean) {
    assertOutletAccess(user, outletId);
    await this.get(productId);
    if (!(await this.prisma.db.outlet.count({ where: { id: outletId } }))) {
      throw AppException.notFound('Outlet tidak ditemukan');
    }
    const row = await this.prisma.tenantTx(async (tx) => {
      const found = await tx.outletPrice.findFirst({ where: { productId, outletId, variantId: null } });
      return found
        ? tx.outletPrice.update({ where: { id: found.id }, data: { isAvailable } })
        : tx.outletPrice.create({ data: { productId, outletId, variantId: null, price: null, isAvailable } as any });
    });
    return {
      id: row.id, outletId, productId, variantId: null, price: row.price == null ? null : Number(row.price),
      isAvailable: row.isAvailable, version: row.version,
    };
  }

  // ---- helper
  private async findVariant(productId: string, variantId: string) {
    const v = await this.prisma.db.variant.findFirst({ where: { id: variantId, productId } });
    if (!v) throw AppException.notFound('Varian tidak ditemukan');
    return v;
  }

  private async assertCategory(id: string) {
    if (!(await this.prisma.db.category.count({ where: { id } }))) {
      throw AppException.badRequest(ErrorCode.CATEGORY_INVALID, 'Kategori tidak ditemukan');
    }
  }

  private async assertGroups(ids: string[]) {
    const n = await this.prisma.db.modifierGroup.count({ where: { id: { in: ids } } });
    if (n !== new Set(ids).size) {
      throw AppException.badRequest(ErrorCode.MODIFIER_GROUP_INVALID, 'Ada grup modifier yang tidak ditemukan');
    }
  }

  private mapUnique(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const info = JSON.stringify(e.meta ?? {}) + e.message;
      return info.includes('barcode')
        ? AppException.conflict(ErrorCode.BARCODE_TAKEN, 'Barcode ini sudah dipakai produk lain')
        : AppException.conflict(ErrorCode.SKU_TAKEN, 'SKU ini sudah dipakai produk lain');
    }
    return e;
  }
}
