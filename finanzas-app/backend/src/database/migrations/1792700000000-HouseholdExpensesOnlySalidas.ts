import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Household expenses are only Salidas now (market purchases live in the
 * shopping list; everything else is a Movimiento). Every row with another
 * category becomes Salidas and keeps the original in "legacyCategory", so the
 * change is reversible. The Postgres enum type is left untouched.
 */
export class HouseholdExpensesOnlySalidas1792700000000 implements MigrationInterface {
  name = 'HouseholdExpensesOnlySalidas1792700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "household_expenses" ADD COLUMN IF NOT EXISTS "legacyCategory" character varying`);
    await queryRunner.query(
      `UPDATE "household_expenses" SET "legacyCategory" = "category"::text WHERE "category" <> 'Salidas' AND "legacyCategory" IS NULL`,
    );
    await queryRunner.query(`UPDATE "household_expenses" SET "category" = 'Salidas' WHERE "category" <> 'Salidas'`);
    await queryRunner.query(`ALTER TABLE "household_expenses" ALTER COLUMN "category" SET DEFAULT 'Salidas'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "household_expenses" SET "category" = "legacyCategory"::"public"."household_expenses_category_enum" WHERE "legacyCategory" IS NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE "household_expenses" ALTER COLUMN "category" SET DEFAULT 'Otros'`);
    await queryRunner.query(`ALTER TABLE "household_expenses" DROP COLUMN IF EXISTS "legacyCategory"`);
  }
}
