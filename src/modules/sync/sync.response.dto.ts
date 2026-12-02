import { ApiProperty } from '@nestjs/swagger';
import { DeviceRefDto } from '../../common/refs.dto.js';

// Baris master data seperti yang diterima perangkat (tanpa tenantId/changeSeq/createdAt/updatedAt).

export class OutletRowDto {
  id!: string;
  code!: string;
  name!: string;
  address!: string | null;
  phone!: string | null;
  timezone!: string;
  /** { taxPercent, taxInclusive, servicePercent, ... } */
  @ApiProperty({ type: 'object', additionalProperties: true }) settings!: Record<string, unknown>;
  version!: number;
}

export class StaffRowDto {
  id!: string;
  name!: string;
  @ApiProperty({ enum: ['OWNER', 'MANAGER', 'CASHIER'] }) role!: string;
  isActive!: boolean;
  /** Hash argon2id untuk verifikasi PIN offline; null bila belum punya PIN. */
  pinHash!: string | null;
}

export class CategoryRowDto {
  id!: string;
  name!: string;
  sortOrder!: number;
  version!: number;
}

export class ProductRowDto {
  id!: string;
  categoryId!: string | null;
  name!: string;
  description!: string | null;
  sku!: string | null;
  barcode!: string | null;
  price!: number;
  cost!: number;
  imageUrl!: string | null;
  isActive!: boolean;
  version!: number;
}

export class VariantRowDto {
  id!: string;
  productId!: string;
  name!: string;
  sku!: string | null;
  barcode!: string | null;
  price!: number;
  cost!: number | null;
  isActive!: boolean;
  sortOrder!: number;
  version!: number;
}

export class ModifierGroupRowDto {
  id!: string;
  name!: string;
  required!: boolean;
  minSelect!: number;
  maxSelect!: number;
  sortOrder!: number;
  version!: number;
}

export class ModifierOptionRowDto {
  id!: string;
  groupId!: string;
  name!: string;
  priceDelta!: number;
  isActive!: boolean;
  sortOrder!: number;
  version!: number;
}

export class ProductModifierGroupRowDto {
  id!: string;
  productId!: string;
  groupId!: string;
  sortOrder!: number;
  version!: number;
}

export class OutletPriceRowDto {
  id!: string;
  outletId!: string;
  productId!: string;
  variantId!: string | null;
  /** null = pakai harga produk/varian. */
  price!: number | null;
  isAvailable!: boolean;
  version!: number;
}

export class BootstrapResponseDto {
  /** Simpan, lalu pakai sebagai `cursor` pada /sync/pull berikutnya. */
  cursor!: number;
  @ApiProperty({ type: [OutletRowDto] }) outlet!: OutletRowDto[];
  @ApiProperty({ type: [StaffRowDto] }) staff!: StaffRowDto[];
  @ApiProperty({ type: [CategoryRowDto] }) category!: CategoryRowDto[];
  @ApiProperty({ type: [ProductRowDto] }) product!: ProductRowDto[];
  @ApiProperty({ type: [VariantRowDto] }) variant!: VariantRowDto[];
  @ApiProperty({ type: [ModifierGroupRowDto] }) modifierGroup!: ModifierGroupRowDto[];
  @ApiProperty({ type: [ModifierOptionRowDto] }) modifierOption!: ModifierOptionRowDto[];
  @ApiProperty({ type: [ProductModifierGroupRowDto] }) productModifierGroup!: ProductModifierGroupRowDto[];
  @ApiProperty({ type: [OutletPriceRowDto] }) outletPrice!: OutletPriceRowDto[];
}

export class ChangeDto {
  @ApiProperty({
    enum: ['outlet', 'staff', 'category', 'product', 'variant', 'modifierGroup', 'modifierOption', 'productModifierGroup', 'outletPrice'],
  })
  entity!: string;
  @ApiProperty({ enum: ['upsert', 'delete'] }) op!: string;
  seq!: number;
  /** Untuk `upsert`: baris lengkap sesuai `entity` (lihat *RowDto). Untuk `delete`: hanya `{ id }`. */
  @ApiProperty({ type: 'object', additionalProperties: true }) data!: Record<string, unknown>;
}

export class PullResponseDto {
  @ApiProperty({ type: [ChangeDto] }) changes!: ChangeDto[];
  /** Cursor untuk panggilan berikutnya (tetap sama bila tidak ada perubahan). */
  nextCursor!: number;
  hasMore!: boolean;
}

export class PushResultDto {
  id!: string;
  @ApiProperty({ enum: ['accepted', 'already_processed', 'rejected'] }) status!: string;
  /** Kode alasan stabil bila rejected, mis. TOTAL_MISMATCH. */
  reason?: string;
  message?: string;
}

export class PushResponseDto {
  /** Urutan sama dengan `events` pada permintaan. */
  @ApiProperty({ type: [PushResultDto] }) results!: PushResultDto[];
}

export class RejectedEventDto {
  id!: string;
  deviceId!: string;
  type!: string;
  @ApiProperty({ enum: ['REJECTED'] }) status!: string;
  /** Gabungan "KODE: pesan"; lihat reasonCode/reasonMessage. */
  reason!: string | null;
  reasonCode!: string | null;
  reasonMessage!: string | null;
  /** Payload asli dari perangkat, tidak diubah. */
  @ApiProperty({ type: 'object', additionalProperties: true }) payload!: Record<string, unknown>;
  occurredAt!: string;
  processedAt!: string;
  @ApiProperty({ type: DeviceRefDto, nullable: true }) device!: DeviceRefDto | null;
}

export class RejectedPageDto {
  @ApiProperty({ type: [RejectedEventDto] }) data!: RejectedEventDto[];
  nextCursor!: string | null;
}
