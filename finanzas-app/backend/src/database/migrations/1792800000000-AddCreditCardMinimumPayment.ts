import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional minimum payment of a credit card statement. Nullable and additive:
 * existing cards keep working with no value.
 */
export class AddCreditCardMinimumPayment1792800000000 implements MigrationInterface {
  name = 'AddCreditCardMinimumPayment1792800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "credit_cards" ADD COLUMN IF NOT EXISTS "minimumPayment" numeric(12,2)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "credit_cards" DROP COLUMN IF EXISTS "minimumPayment"`);
  }
}
