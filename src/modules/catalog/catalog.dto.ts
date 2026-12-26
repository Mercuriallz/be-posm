import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToUndef = ({ value }: { value: unknown }) => (value === '' ? undefined : trim({ value }));

/** Uang = integer rupiah, bukan desimal. */
const Money = () => (t: object, k: string) => {
  IsInt()(t, k); Min(0)(t, k); Max(1_000_000_000_000)(t, k);
};
const Name = () => (t: object, k: string) => {
  Transform(trim)(t, k); IsString()(t, k); IsNotEmpty()(t, k); MaxLength(150)(t, k);
};

// ---- Kategori
export class CreateCategoryDto {
  @Name() name!: string;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
export class UpdateCategoryDto {
  @IsOptional() @Name() name?: string;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}

// ---- Varian
export class CreateVariantDto {
  @Name() name!: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) sku?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) barcode?: string;
  @Money() price!: number;
  @IsOptional() @Money() cost?: number;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
export class UpdateVariantDto {
  @IsOptional() @Name() name?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) sku?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) barcode?: string;
  @IsOptional() @Money() price?: number;
  @IsOptional() @Money() cost?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}

// ---- Produk
export class CreateProductDto {
  @Name() name!: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) sku?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) barcode?: string;
  @Money() price!: number;
  @IsOptional() @Money() cost?: number;
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;

  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CreateVariantDto)
  variants?: CreateVariantDto[];

  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID(undefined, { each: true })
  modifierGroupIds?: string[];
}

export class UpdateProductDto {
  @IsOptional() @Name() name?: string;
  /** null = lepas dari kategori */
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) sku?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(60) barcode?: string;
  @IsOptional() @Money() price?: number;
  @IsOptional() @Money() cost?: number;
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ProductListQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 20;
  @IsOptional() @IsUUID() cursor?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() isActive?: boolean;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) q?: string;
}

export class SetProductModifierGroupsDto {
  @IsArray() @ArrayMaxSize(20) @IsUUID(undefined, { each: true }) groupIds!: string[];
}

export class OutletPriceDto {
  @IsUUID() outletId!: string;
  @IsOptional() @IsUUID() variantId?: string;
  /** Kosong = pakai harga dasar produk/varian */
  @IsOptional() @Money() price?: number;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
}
export class SetAvailabilityDto {
  @IsUUID() outletId!: string;
  @IsBoolean() isAvailable!: boolean;
}

export class SetOutletPricesDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => OutletPriceDto)
  prices!: OutletPriceDto[];
}

// ---- Modifier
export class ModifierOptionInput {
  @Name() name!: string;
  @IsOptional() @IsInt() @Min(-1_000_000_000) @Max(1_000_000_000) priceDelta?: number;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
export class UpdateModifierOptionDto {
  @IsOptional() @Name() name?: string;
  @IsOptional() @IsInt() @Min(-1_000_000_000) @Max(1_000_000_000) priceDelta?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
export class CreateModifierGroupDto {
  @Name() name!: string;
  /** Wajib dipilih (minimal 1). */
  @IsOptional() @IsBoolean() required?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(50) minSelect?: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) maxSelect?: number;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ModifierOptionInput)
  options?: ModifierOptionInput[];
}
export class UpdateModifierGroupDto {
  @IsOptional() @Name() name?: string;
  @IsOptional() @IsBoolean() required?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(50) minSelect?: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) maxSelect?: number;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
