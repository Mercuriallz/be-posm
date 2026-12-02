import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class CursorQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit: number = 20;

  @IsOptional() @IsUUID()
  cursor?: string;
}

/** Paginasi cursor berbasis id (UUID v7 berurutan waktu). Panggil findMany dengan take: limit + 1. */
export function toPage<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  return { data, nextCursor: hasMore ? data[data.length - 1]!.id : null };
}

export const cursorArgs = (q: CursorQuery) => ({
  take: q.limit + 1,
  orderBy: { id: 'asc' as const },
  ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
});
