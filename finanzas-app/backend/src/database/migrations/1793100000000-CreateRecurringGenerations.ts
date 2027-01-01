import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Durable per-(recurring transaction, month) generation markers. Additive only:
 * no existing transaction or recurring row is modified.
 *
 * Existing markers are backfilled from two sources so the first run after
 * deploy never duplicates an already generated month:
 * 1. Every (recurring, month) with a transaction that matches what the old
 *    generateForMonth created: same house, type 'gasto', concept = recurring
 *    name, same amount and category, local currency (no foreign snapshot) and
 *    a date inside that month. transaction_id is linked only when the match is
 *    unambiguous: one matching transaction for the (recurring, month) and that
 *    transaction not claimed by another recurring row in the same month.
 * 2. Every month in recurring_transactions.lastGeneratedAt that has no marker
 *    yet.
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

    // Markers for months that already have a generated transaction (the old
    // code applied no marker, so months before the deploy have none).
    await queryRunner.query(`
      WITH matches AS (
        SELECT rt."id" AS recurring_id,
               to_char(t."date", 'YYYY-MM') AS month,
               count(*) AS tx_count,
               min(t."id"::text) AS tx_id
        FROM "recurring_transactions" rt
        JOIN "transactions" t
          ON t."house_id" = rt."house_id"
         AND t."type" = 'gasto'
         AND t."concept" = rt."name"
         AND t."amount" = rt."amount"
         AND t."category" IS NOT DISTINCT FROM rt."category"
         AND t."currencyCode" IS NULL
         AND t."originalAmount" IS NULL
        WHERE rt."house_id" IS NOT NULL
        GROUP BY rt."id", to_char(t."date", 'YYYY-MM')
      ),
      unique_claims AS (
        SELECT m."month", m.tx_id, count(*) AS claim_count
        FROM matches m
        WHERE m.tx_count = 1
        GROUP BY m."month", m.tx_id
      )
      INSERT INTO "recurring_generations" ("id", "recurring_id", "month", "transaction_id")
      SELECT uuid_generate_v4(),
             m.recurring_id,
             m.month,
             CASE WHEN m.tx_count = 1 AND u.claim_count = 1 THEN m.tx_id::uuid ELSE NULL END
      FROM matches m
      LEFT JOIN unique_claims u ON u."month" = m."month" AND u.tx_id = m.tx_id
      ON CONFLICT ("recurring_id", "month") DO NOTHING
    `);

    // Markers for the month recorded in lastGeneratedAt (even if the old
    // transaction was deleted later). Runs after the match backfill so it
    // never shadows a marker with a linked transaction_id.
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
