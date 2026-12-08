import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { toPage } from '../../common/pagination.js';
import type { CreateIngredientDto, IngredientListQuery, RecipeLineDto, UpdateIngredientDto } from './inventory.dto.js';
import { ingredientView, recipeView } from './inventory.view.js';

@Injectable()
export class IngredientsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: IngredientListQuery) {
    const where: Prisma.IngredientWhereInput = {
      ...(q.isActive !== undefined && { isActive: q.isActive }),
      ...(q.q && { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { sku: q.q }] }),
    };
    const rows = await this.prisma.db.ingredient.findMany({
      where, orderBy: { id: 'asc' }, take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = toPage(rows, q.limit);
    return { data: page.data.map(ingredientView), nextCursor: page.nextCursor };
  }

  async get(id: string) {
    const i = await this.prisma.db.ingredient.findUnique({ where: { id } });
    if (!i) throw AppException.notFound('Bahan baku tidak ditemukan');
    return ingredientView(i);
  }

  async create(dto: CreateIngredientDto) {
    try {
      return ingredientView(await this.prisma.db.ingredient.create({ data: dto as never }));
    } catch (e) { throw this.mapUnique(e); }
  }

  async update(id: string, dto: UpdateIngredientDto) {
    await this.get(id);
    try {
      return ingredientView(await this.prisma.db.ingredient.update({ where: { id }, data: dto as never }));
    } catch (e) { throw this.mapUnique(e); }
  }

  /** Hapus lunak; resep yang memakai bahan ini ikut dilepas. Riwayat stok tetap ada. */
  async remove(id: string) {
    await this.get(id);
    await this.prisma.tenantTx(async (tx) => {
      await tx.recipeItem.updateMany({ where: { ingredientId: id }, data: { deletedAt: new Date() } });
      await tx.ingredient.update({ where: { id }, data: { deletedAt: new Date() } });
    });
    return { ok: true };
  }

  // ---- Resep

  async getRecipe(productId: string) {
    await this.assertProduct(productId);
    const rows = await this.prisma.db.recipeItem.findMany({
      where: { productId }, include: { ingredient: true }, orderBy: { id: 'asc' },
    });
    return { productId, items: rows.map(recipeView) };
  }

  /** Ganti seluruh resep produk. Daftar kosong menghapus resep. */
  async setRecipe(productId: string, lines: RecipeLineDto[]) {
    await this.assertProduct(productId);
    const bad = (m: string) => AppException.badRequest(ErrorCode.RECIPE_INVALID, m);

    const key = (l: RecipeLineDto) => `${l.variantId ?? ''}|${l.ingredientId}`;
    if (new Set(lines.map(key)).size !== lines.length) throw bad('Bahan yang sama muncul dua kali pada resep');

    const ingIds = [...new Set(lines.map((l) => l.ingredientId))];
    if (ingIds.length) {
      const n = await this.prisma.db.ingredient.count({ where: { id: { in: ingIds } } });
      if (n !== ingIds.length) throw bad('Ada bahan baku yang tidak ditemukan');
    }
    const varIds = [...new Set(lines.map((l) => l.variantId).filter((v): v is string => !!v))];
    if (varIds.length) {
      const n = await this.prisma.db.variant.count({ where: { id: { in: varIds }, productId } });
      if (n !== varIds.length) throw bad('Ada varian yang bukan milik produk ini');
    }

    await this.prisma.tenantTx(async (tx) => {
      await tx.recipeItem.updateMany({ where: { productId }, data: { deletedAt: new Date() } });
      if (lines.length) {
        await tx.recipeItem.createMany({
          data: lines.map((l) => ({ productId, ingredientId: l.ingredientId, variantId: l.variantId ?? null, qty: l.qty })) as never,
        });
      }
    });
    return this.getRecipe(productId);
  }

  private async assertProduct(id: string) {
    if (!(await this.prisma.db.product.findUnique({ where: { id }, select: { id: true } }))) {
      throw AppException.notFound('Produk tidak ditemukan');
    }
  }

  private mapUnique(e: unknown) {
    if ((e as { code?: string }).code === 'P2002') return AppException.conflict(ErrorCode.INGREDIENT_SKU_TAKEN, 'SKU bahan sudah dipakai');
    return e;
  }
}
