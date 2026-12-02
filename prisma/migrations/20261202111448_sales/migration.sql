-- CreateEnum
CREATE TYPE "CashMovementType" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('COMPLETED', 'VOIDED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'QRIS', 'CARD', 'OTHER');

-- CreateEnum
CREATE TYPE "SyncEventStatus" AS ENUM ('ACCEPTED', 'REJECTED');

-- AlterTable
ALTER TABLE "category" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "modifier_group" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "modifier_option" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "outlet" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "outlet_price" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "product_modifier_group" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "user_outlet_role" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "variant" ADD COLUMN     "change_seq" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "shift" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "opened_by_id" UUID NOT NULL,
    "closed_by_id" UUID,
    "opened_at" TIMESTAMP(3) NOT NULL,
    "closed_at" TIMESTAMP(3),
    "opening_cash" BIGINT NOT NULL DEFAULT 0,
    "closing_cash" BIGINT,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "CashMovementType" NOT NULL,
    "amount" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "cash_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "shift_id" UUID,
    "cashier_id" UUID NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'COMPLETED',
    "subtotal" BIGINT NOT NULL,
    "discount_total" BIGINT NOT NULL DEFAULT 0,
    "tax_total" BIGINT NOT NULL DEFAULT 0,
    "service_total" BIGINT NOT NULL DEFAULT 0,
    "rounding_total" BIGINT NOT NULL DEFAULT 0,
    "total" BIGINT NOT NULL,
    "note" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "name" TEXT NOT NULL,
    "variant_name" TEXT,
    "unit_price" BIGINT NOT NULL,
    "qty" INTEGER NOT NULL,
    "discount" BIGINT NOT NULL DEFAULT 0,
    "line_total" BIGINT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "order_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_modifier" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "option_id" UUID,
    "name" TEXT NOT NULL,
    "price_delta" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "order_item_modifier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" BIGINT NOT NULL,
    "cash_received" BIGINT,
    "change_given" BIGINT,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_event" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" "SyncEventStatus" NOT NULL,
    "reason" TEXT,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_change_seq" (
    "tenant_id" UUID NOT NULL,
    "seq" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "tenant_change_seq_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateIndex
CREATE INDEX "shift_tenant_id_outlet_id_opened_at_idx" ON "shift"("tenant_id", "outlet_id", "opened_at");

-- CreateIndex
CREATE INDEX "cash_movement_tenant_id_shift_id_idx" ON "cash_movement"("tenant_id", "shift_id");

-- CreateIndex
CREATE INDEX "order_tenant_id_outlet_id_occurred_at_idx" ON "order"("tenant_id", "outlet_id", "occurred_at");

-- CreateIndex
CREATE INDEX "order_tenant_id_shift_id_idx" ON "order"("tenant_id", "shift_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_tenant_id_receipt_no_key" ON "order"("tenant_id", "receipt_no");

-- CreateIndex
CREATE INDEX "order_item_tenant_id_order_id_idx" ON "order_item"("tenant_id", "order_id");

-- CreateIndex
CREATE INDEX "order_item_tenant_id_product_id_idx" ON "order_item"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "order_item_modifier_tenant_id_order_item_id_idx" ON "order_item_modifier"("tenant_id", "order_item_id");

-- CreateIndex
CREATE INDEX "payment_tenant_id_order_id_idx" ON "payment"("tenant_id", "order_id");

-- CreateIndex
CREATE INDEX "sync_event_tenant_id_status_processed_at_idx" ON "sync_event"("tenant_id", "status", "processed_at");

-- CreateIndex
CREATE INDEX "category_tenant_id_change_seq_idx" ON "category"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "modifier_group_tenant_id_change_seq_idx" ON "modifier_group"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "modifier_option_tenant_id_change_seq_idx" ON "modifier_option"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "outlet_tenant_id_change_seq_idx" ON "outlet"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "outlet_price_tenant_id_change_seq_idx" ON "outlet_price"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "product_tenant_id_change_seq_idx" ON "product"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "product_modifier_group_tenant_id_change_seq_idx" ON "product_modifier_group"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "user_tenant_id_change_seq_idx" ON "user"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "user_outlet_role_tenant_id_change_seq_idx" ON "user_outlet_role"("tenant_id", "change_seq");

-- CreateIndex
CREATE INDEX "variant_tenant_id_change_seq_idx" ON "variant"("tenant_id", "change_seq");

-- AddForeignKey
ALTER TABLE "shift" ADD CONSTRAINT "shift_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift" ADD CONSTRAINT "shift_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift" ADD CONSTRAINT "shift_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order" ADD CONSTRAINT "order_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order" ADD CONSTRAINT "order_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order" ADD CONSTRAINT "order_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_modifier" ADD CONSTRAINT "order_item_modifier_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_modifier" ADD CONSTRAINT "order_item_modifier_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_event" ADD CONSTRAINT "sync_event_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============ RLS untuk tabel penjualan & sinkron ============
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shift','cash_movement','"order"','order_item','order_item_modifier','payment','sync_event','tenant_change_seq'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %s USING (app_bypass() OR tenant_id = app_tenant_id()) WITH CHECK (app_bypass() OR tenant_id = app_tenant_id())',
      t);
  END LOOP;
END $$;

-- ============ change_seq: nomor urut perubahan per tenant ============
-- Baris penghitung dikunci sampai transaksi commit, jadi urutan commit = urutan seq
-- dan klien yang menarik dengan cursor tidak pernah melewatkan perubahan.
CREATE FUNCTION assign_change_seq() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO tenant_change_seq (tenant_id, seq) VALUES (NEW.tenant_id, 1)
  ON CONFLICT (tenant_id) DO UPDATE SET seq = tenant_change_seq.seq + 1
  RETURNING seq INTO NEW.change_seq;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['outlet','"user"','user_outlet_role','category','product','variant','modifier_group','modifier_option','product_modifier_group','outlet_price'] LOOP
    EXECUTE format('CREATE TRIGGER %s_change_seq BEFORE INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION assign_change_seq()', replace(t,'"',''), t);
  END LOOP;
END $$;

-- Data lama: beri seq berurutan per tenant agar bootstrap/pull pertama konsisten.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['outlet','"user"','user_outlet_role','category','product','variant','modifier_group','modifier_option','product_modifier_group','outlet_price'] LOOP
    EXECUTE format('UPDATE %s SET updated_at = updated_at', t); -- memicu trigger
  END LOOP;
END $$;
