import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Durable per-(recurring transaction, month) generation markers. Additive only:
 * no existing transaction or recurring row is modified. Existing markers are
 * backfilled from recurring_transactions.lastGeneratedAt so the first run
 * after deploy does not duplicate the month already generated.
 */
export class CreateRecurringGenerations1793100000000 implements MigrationInterface {
  name = 'CreateRecurringGenerations1793100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "recurring_generations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "recurring_id" uuid NOT NULL,
        "month" character varying(7) NOT NULL,
        "transaction_id" uuid,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_recurring_generations_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_recurring_generations_recurring_month" UNIQUE ("recurring_id", "month"),
        CONSTRAINT "FK_recurring_generations_recurring" FOREIGN KEY ("recurring_id") REFERENCES "recurring_transactions"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_recurring_generations_transaction" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )`,
    );

    await queryRunner.query(`
      INSERT INTO "recurring_generations" ("id", "recurring_id", "month", "transaction_id")
      SELECT uuid_generate_v4(), rt."id", to_char(rt."lastGeneratedAt", 'YYYY-MM'), NULL
      FROM "recurring_transactions" rt
      WHERE rt."lastGeneratedAt" IS NOT NULL
      ON CONFLICT ("recurring_id", "month") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "recurring_generations"`);
  }
}
