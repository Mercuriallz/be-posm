import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException, ErrorCode } from '../../common/errors/app.exception.js';
import { CursorQuery, cursorArgs, toPage } from '../../common/pagination.js';
import type {
  CreateModifierGroupDto, ModifierOptionInput, UpdateModifierGroupDto, UpdateModifierOptionDto,
} from './catalog.dto.js';

const withOptions = {
  options: { where: { deletedAt: null }, orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }] },
};

/** required ⇒ minimal pilih 1; min tidak boleh melebihi max. */
function normalizeSelection(d: { required?: boolean; minSelect?: number; maxSelect?: number }, base = { minSelect: 0, maxSelect: 1 }) {
  const max = d.maxSelect ?? base.maxSelect;
  let min = d.minSelect ?? base.minSelect;
  if (d.required && min < 1) min = 1;
  if (min > max) {
    throw AppException.badRequest(ErrorCode.MODIFIER_SELECTION_INVALID, 'Pilihan minimum tidak boleh lebih besar dari maksimum');
  }
  return { minSelect: min, maxSelect: max };
}

@Injectable()
export class ModifiersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: CursorQuery) {
    const rows = await this.prisma.db.modifierGroup.findMany({ include: withOptions, ...cursorArgs(q) });
    return toPage(rows, q.limit);
  }

  async get(id: string) {
    const g = await this.prisma.db.modifierGroup.findUnique({ where: { id }, include: withOptions });
    if (!g) throw AppException.notFound('Grup modifier tidak ditemukan');
    return g;
  }

  async create(dto: CreateModifierGroupDto) {
    const sel = normalizeSelection(dto);
    const id = await this.prisma.tenantTx(async (tx) => {
      const g = await tx.modifierGroup.create({
        data: { name: dto.name, required: dto.required ?? false, sortOrder: dto.sortOrder ?? 0, ...sel } as any,
      });
      if (dto.options?.length) {
        await tx.modifierOption.createMany({
          data: dto.options.map((o, i) => ({
            groupId: g.id, name: o.name, priceDelta: o.priceDelta ?? 0, sortOrder: o.sortOrder ?? i,
          })) as any,
        });
      }
      return g.id;
    });
    return this.get(id);
  }

  async update(id: string, dto: UpdateModifierGroupDto) {
    const g = await this.get(id);
    const sel = normalizeSelection(
      { required: dto.required ?? g.required, minSelect: dto.minSelect, maxSelect: dto.maxSelect },
      { minSelect: g.minSelect, maxSelect: g.maxSelect },
    );
    const { name, required, sortOrder } = dto;
    await this.prisma.db.modifierGroup.update({
      where: { id },
      data: { ...(name !== undefined && { name }), ...(required !== undefined && { required }), ...(sortOrder !== undefined && { sortOrder }), ...sel },
    });
    return this.get(id);
  }

  async remove(id: string) {
    await this.get(id);
    const now = new Date();
    await this.prisma.tenantTx(async (tx) => {
      await tx.productModifierGroup.deleteMany({ where: { groupId: id } });
      await tx.modifierOption.updateMany({ where: { groupId: id }, data: { deletedAt: now } });
      await tx.modifierGroup.update({ where: { id }, data: { deletedAt: now } });
    });
    return { ok: true };
  }

  async addOption(groupId: string, dto: ModifierOptionInput) {
    await this.get(groupId);
    return this.prisma.db.modifierOption.create({
      data: { groupId, name: dto.name, priceDelta: dto.priceDelta ?? 0, sortOrder: dto.sortOrder ?? 0 } as any,
    });
  }

  async updateOption(groupId: string, optionId: string, dto: UpdateModifierOptionDto) {
    await this.findOption(groupId, optionId);
    return this.prisma.db.modifierOption.update({ where: { id: optionId }, data: dto });
  }

  async removeOption(groupId: string, optionId: string) {
    await this.findOption(groupId, optionId);
    await this.prisma.db.modifierOption.update({ where: { id: optionId }, data: { deletedAt: new Date() } });
    return { ok: true };
  }

  private async findOption(groupId: string, optionId: string) {
    const o = await this.prisma.db.modifierOption.findFirst({ where: { id: optionId, groupId } });
    if (!o) throw AppException.notFound('Opsi modifier tidak ditemukan');
    return o;
  }
}
