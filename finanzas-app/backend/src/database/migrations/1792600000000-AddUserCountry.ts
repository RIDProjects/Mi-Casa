import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the user's country of residence (ISO-2). Nullable: existing users keep
 * the full edition until they pick a country.
 */
export class AddUserCountry1792600000000 implements MigrationInterface {
  name = 'AddUserCountry1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "country" character varying(2)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "country"`);
  }
}
