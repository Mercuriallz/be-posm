-- CreateEnum
CREATE TYPE "QrisStatus" AS ENUM ('PENDING', 'PAID', 'EXPIRED');

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'REFUNDED';

-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "qris_intent_id" UUID,
ADD COLUMN     "reference" TEXT;

-- CreateTable
CREATE TABLE "refund" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "shift_id" UUID,
    "requested_by_id" UUID NOT NULL,
    "approved_by_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "cash_amount" BIGINT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qris_intent" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" "QrisStatus" NOT NULL DEFAULT 'PENDING',
    "provider_ref" TEXT NOT NULL,
    "qr_string" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qris_intent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "refund_order_id_key" ON "refund"("order_id");

-- CreateIndex
CREATE INDEX "refund_tenant_id_outlet_id_occurred_at_idx" ON "refund"("tenant_id", "outlet_id", "occurred_at");

-- CreateIndex
CREATE INDEX "refund_tenant_id_shift_id_idx" ON "refund"("tenant_id", "shift_id");

-- CreateIndex
CREATE UNIQUE INDEX "qris_intent_provider_ref_key" ON "qris_intent"("provider_ref");

-- CreateIndex
CREATE INDEX "qris_intent_tenant_id_outlet_id_created_at_idx" ON "qris_intent"("tenant_id", "outlet_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_qris_intent_id_key" ON "payment"("qris_intent_id");

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_qris_intent_id_fkey" FOREIGN KEY ("qris_intent_id") REFERENCES "qris_intent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qris_intent" ADD CONSTRAINT "qris_intent_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============ Pembayaran & refund: aturan tambahan ============

-- Idempotensi refund: satu baris order_item mengembalikan satu bahan paling banyak sekali.
CREATE UNIQUE INDEX "stock_movement_refund_once" ON "stock_movement" ("tenant_id", "ref_id", "ingredient_id")
  WHERE "type" = 'REFUND';

-- Refund append-only seperti jurnal lain.
CREATE FUNCTION refund_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'refund bersifat append-only';
END $$;
CREATE TRIGGER refund_no_update BEFORE UPDATE OR DELETE ON "refund"
  FOR EACH ROW EXECUTE FUNCTION refund_immutable();

-- ============ RLS ============
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['refund','qris_intent'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %s USING (app_bypass() OR tenant_id = app_tenant_id()) WITH CHECK (app_bypass() OR tenant_id = app_tenant_id())',
      t);
  END LOOP;
END $$;
