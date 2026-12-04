import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Abonos (partial payments) on debts. A new table only: existing debts are untouched and
 * "debts.amount" keeps meaning the balance still owed. Dropping the table loses only the
 * payment history, never a debt.
 */
export class CreateDebtPayments1792900000000 implements MigrationInterface {
  name = 'CreateDebtPayments1792900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "debt_payments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "amount" numeric(12,2) NOT NULL,
        "note" character varying,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "debt_id" uuid NOT NULL,
        CONSTRAINT "PK_debt_payments_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_debt_payments_debt" FOREIGN KEY ("debt_id") REFERENCES "debts"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`,
    );
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_debt_payments_debt" ON "debt_payments" ("debt_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_debt_payments_debt"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "debt_payments"`);
  }
}
