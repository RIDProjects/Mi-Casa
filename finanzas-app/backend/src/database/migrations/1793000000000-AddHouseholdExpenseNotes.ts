import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional free-text note on a household expense (Salida). Nullable and additive:
 * existing rows keep working with no note.
 */
export class AddHouseholdExpenseNotes1793000000000 implements MigrationInterface {
  name = 'AddHouseholdExpenseNotes1793000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "household_expenses" ADD COLUMN IF NOT EXISTS "notes" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "household_expenses" DROP COLUMN IF EXISTS "notes"`);
  }
}
