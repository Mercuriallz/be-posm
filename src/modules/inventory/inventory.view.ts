import type { Prisma } from '../../generated/prisma/client.js';

/** Decimal(14,3) → number (aman: <= 1e9 dengan 3 desimal masih presisi di double). */
export const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : d.toNumber());

type Ingredient = { id: string; name: string; unit: string; sku: string | null; minStock: Prisma.Decimal; isActive: boolean; createdAt: Date; updatedAt: Date; version: number };

export const ingredientView = (i: Ingredient) => ({
  id: i.id, name: i.name, unit: i.unit, sku: i.sku, minStock: num(i.minStock)!, isActive: i.isActive,
  createdAt: i.createdAt, updatedAt: i.updatedAt, version: i.version,
});

export const recipeView = (r: { id: string; variantId: string | null; ingredientId: string; qty: Prisma.Decimal; ingredient: { name: string; unit: string } }) => ({
  id: r.id, variantId: r.variantId, ingredientId: r.ingredientId, ingredientName: r.ingredient.name,
  unit: r.ingredient.unit, qty: num(r.qty)!,
});

export const movementView = (m: {
  id: string; outletId: string; ingredientId: string; type: string; qty: Prisma.Decimal; balanceAfter: Prisma.Decimal;
  unitCost: bigint | null; refId: string | null; note: string | null; userId: string | null; occurredAt: Date; createdAt: Date;
}) => ({
  id: m.id, outletId: m.outletId, ingredientId: m.ingredientId, type: m.type, qty: num(m.qty)!, balanceAfter: num(m.balanceAfter)!,
  unitCost: m.unitCost == null ? null : Number(m.unitCost), refId: m.refId, note: m.note, userId: m.userId,
  occurredAt: m.occurredAt, createdAt: m.createdAt,
});
