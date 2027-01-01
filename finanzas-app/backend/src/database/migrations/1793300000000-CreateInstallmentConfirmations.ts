import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Monthly payment reminders and their confirmation (S13). Additive only:
 * 1. New table `installment_confirmations` with one row per (obligation, month)
 *    — the unique constraint is what makes the daily job and the confirm
 *    endpoint idempotent.
 * 2. Two optional nullable columns on `debts` so a debt can be a "deuda con
 *    abono fijo": `monthlyPayment` (amount of the fixed monthly abono) and
 *    `paymentDay` (its due day). Existing debts keep both NULL, which means
 *    "not a fixed-abono debt": the job skips them and nothing else changes.
 *
 * Dropping the table only loses the reminders/answers; the payments themselves
 * live in each obligation's own store (cuotas, loans, credit_cards,
 * debt_payments) and are never touched by down().
 */
export class CreateInstallmentConfirmations1793300000000 implements MigrationInterface {
  name = 'CreateInstallmentConfirmations1793300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "installment_confirmations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "house_id" uuid NOT NULL,
        "obligationType" character varying(20) NOT NULL,
        "obligation_id" uuid NOT NULL,
        "month" character varying(7) NOT NULL,
        "label" character varying,
        "amount_local" numeric(12,2) NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'pending',
        "confirmed_at" TIMESTAMP WITH TIME ZONE,
        "payment_reference" jsonb,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_installment_confirmations_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_installment_confirmations_obligation_month" UNIQUE ("obligationType", "obligation_id", "month"),
        CONSTRAINT "FK_installment_confirmations_house" FOREIGN KEY ("house_id") REFERENCES "houses"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_installment_confirmations_house_id" ON "installment_confirmations" ("house_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_installment_confirmations_status" ON "installment_confirmations" ("status")`,
    );

    await queryRunner.query(`ALTER TABLE "debts" ADD COLUMN IF NOT EXISTS "monthlyPayment" numeric(12,2)`);
    await queryRunner.query(`ALTER TABLE "debts" ADD COLUMN IF NOT EXISTS "paymentDay" integer`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "debts" DROP COLUMN IF EXISTS "paymentDay"`);
    await queryRunner.query(`ALTER TABLE "debts" DROP COLUMN IF EXISTS "monthlyPayment"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_installment_confirmations_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_installment_confirmations_house_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "installment_confirmations"`);
  }
}
