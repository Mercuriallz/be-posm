import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

type Ids = Iterable<string | null | undefined> | undefined;
const uniq = (x: Ids) => [...new Set([...(x ?? [])].filter((v): v is string => !!v))];

/**
 * Nama untuk id yang tersimpan di order/shift (kasir, perangkat, outlet). Baris yang sudah dihapus tetap dicari
 * supaya riwayat lama tidak kehilangan nama. Owner dan manajer sama-sama bisa melihatnya (tanpa lewat /staff).
 */
@Injectable()
export class RefsService {
  constructor(private readonly prisma: PrismaService) {}

  async load(ids: { users?: Ids; devices?: Ids; outlets?: Ids }) {
    const db = this.prisma.db;
    const [u, d, o] = await Promise.all([
      uniq(ids.users).length ? db.user.findMany({ where: { id: { in: uniq(ids.users) }, deletedAt: undefined }, select: { id: true, name: true } }) : [],
      uniq(ids.devices).length ? db.device.findMany({ where: { id: { in: uniq(ids.devices) }, deletedAt: undefined }, select: { id: true, name: true, code: true } }) : [],
      uniq(ids.outlets).length ? db.outlet.findMany({ where: { id: { in: uniq(ids.outlets) }, deletedAt: undefined }, select: { id: true, name: true } }) : [],
    ]);
    const users = new Map(u.map((x) => [x.id, x]));
    const devices = new Map(d.map((x) => [x.id, x]));
    const outlets = new Map(o.map((x) => [x.id, x]));
    return {
      user: (id?: string | null) => (id ? users.get(id) ?? null : null),
      device: (id?: string | null) => (id ? devices.get(id) ?? null : null),
      outlet: (id?: string | null) => (id ? outlets.get(id) ?? null : null),
    };
  }
}
