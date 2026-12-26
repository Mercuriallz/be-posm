import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString,
  IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { StockMovementType, StockOpnameStatus } from '../../generated/prisma/client.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToUndef = ({ value }: { value: unknown }) => (value === '' ? undefined : trim({ value }));
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

/** Jumlah stok: paling banyak 3 desimal (sesuai kolom NUMERIC(14,3)). */
const Qty = (min = 0.001) => (t: object, k: string) => {
  IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 3 })(t, k); Min(min)(t, k); Max(1_000_000_000)(t, k);
};
const Name = () => (t: object, k: string) => {
  Transform(trim)(t, k); IsString()(t, k); IsNotEmpty()(t, k); MaxLength(150)(t, k);
};

class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 20;
  @IsOptional() @IsUUID() cursor?: string;
}

// ---- Bahan baku
export class CreateIngredientDto {
  @Name() name!: string;
  /** Satuan dasar, mis. gram, ml, pcs. Semua jumlah (resep, stok) memakai satuan ini. */
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(20) unit!: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) sku?: string;
  /** Batas minimum per outlet; 0 = tidak dipantau. */
  @IsOptional() @Qty(0) minStock?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateIngredientDto {
  @IsOptional() @Name() name?: string;
  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(20) unit?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) sku?: string;
  @IsOptional() @Qty(0) minStock?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class IngredientListQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}

// ---- Resep
export class RecipeLineDto {
  @IsUUID() ingredientId!: string;
  /** Kosong = berlaku untuk semua varian; terisi = khusus varian itu (menggantikan resep produk). */
  @IsOptional() @IsUUID() variantId?: string;
  /** Takaran bahan per 1 porsi produk. */
  @Qty() qty!: number;
}
export class SetRecipeDto {
  /** Daftar kosong = hapus resep. */
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => RecipeLineDto)
  items!: RecipeLineDto[];
}

// ---- Stok & kartu stok
export class StockListQuery extends PageQuery {
  @IsUUID() outletId!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) q?: string;
  /** Hanya yang stoknya <= batas minimum (dan batas > 0). */
  @IsOptional() @Transform(toBool) @IsBoolean() lowStock?: boolean;
  /** Hanya yang stoknya minus (penjualan offline melebihi stok server). */
  @IsOptional() @Transform(toBool) @IsBoolean() negative?: boolean;
}

export class ProductStatusQuery {
  @IsUUID() outletId!: string;
}

export class MovementListQuery extends PageQuery {
  @IsUUID() outletId!: string;
  @IsOptional() @IsUUID() ingredientId?: string;
  @IsOptional() @IsEnum(StockMovementType) type?: StockMovementType;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

// ---- Stok masuk
export class StockInItemDto {
  @IsUUID() ingredientId!: string;
  @Qty() qty!: number;
  /** Harga beli per satuan dasar (rupiah bulat). */
  @IsInt() @Min(0) @Max(1_000_000_000) unitCost!: number;
}
export class CreateStockInDto {
  @IsUUID() outletId!: string;
  @IsOptional() @IsDateString() occurredAt?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => StockInItemDto)
  items!: StockInItemDto[];
}

// ---- Opname
export class OpnameItemDto {
  @IsUUID() ingredientId!: string;
  /** Stok fisik hasil hitung. */
  @Qty(0) countedQty!: number;
}
export class CreateOpnameDto {
  @IsUUID() outletId!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => OpnameItemDto)
  items!: OpnameItemDto[];
}
export class UpdateOpnameDto {
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  /** Bila diisi, menggantikan seluruh daftar hitung. */
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => OpnameItemDto)
  items?: OpnameItemDto[];
}
export class OpnameListQuery extends PageQuery {
  @IsOptional() @IsUUID() outletId?: string;
  @IsOptional() @IsEnum(StockOpnameStatus) status?: StockOpnameStatus;
}
