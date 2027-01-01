import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * S7: freezes the local-currency value of every Compra (purchase item) at
 * write time. Adds nullable `amountLocal` / `exchangeRate` snapshot columns
 * and backfills existing rows.
 *
 * Item date: `purchase_items` has no explicit date column. Its date is the
 * day it was registered (`createdAt`), taken in America/Havana; the list's
 * `name` only holds the accounting month (YYYY-MM). The item's own date is
 * therefore the "día de cada gasto" requested by the user.
 *
 * Rate precedence (mirrors HouseCurrenciesService.resolveSnapshotRate):
 *   1. no currency or the house local currency → rate 1;
 *   2. newest rate on/before the item date (direct, else inverse);
 *   3. ONLY as a last resort, the earliest rate after the item date
 *      (direct, else inverse), counted and logged via RAISE NOTICE;
 *   4. if the house has no local currency or no rate at all, the snapshot
 *      stays NULL (reads keep the old read-time fallback; never fabricates 1).
 *
 * `down()` drops both columns.
 */
export class AddPurchaseItemSnapshots1793200000000 implements MigrationInterface {
  name = 'AddPurchaseItemSnapshots1793200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "amountLocal" numeric(12,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_items" ADD COLUMN IF NOT EXISTS "exchangeRate" numeric(24,12)`,
    );

    await queryRunner.query(`
      DO $$
      DECLARE
        rec RECORD;
        v_local TEXT;
        v_date DATE;
        v_rate NUMERIC;
        v_total INTEGER := 0;
        v_fallback INTEGER := 0;
        v_unresolved INTEGER := 0;
      BEGIN
        FOR rec IN
          SELECT pi."id", pi."quantity", pi."unitPrice", pi."currency", pi."createdAt",
                 pl."house_id"
          FROM "purchase_items" pi
          JOIN "purchase_lists" pl ON pl."id" = pi."list_id"
          WHERE pi."amountLocal" IS NULL
            AND pl."house_id" IS NOT NULL
          ORDER BY pi."createdAt" ASC, pi."id" ASC
        LOOP
          v_total := v_total + 1;
          v_rate := NULL;

          SELECT hc."currencyCode" INTO v_local
          FROM "house_currencies" hc
          WHERE hc."house_id" = rec."house_id" AND hc."isLocal" = true
          ORDER BY hc."createdAt" ASC
          LIMIT 1;

          IF v_local IS NULL THEN
            v_unresolved := v_unresolved + 1;
            CONTINUE;
          END IF;

          -- createdAt is stored as a timestamp in UTC (server/session zone);
          -- convert the instant to the app calendar date in America/Havana.
          v_date := (rec."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Havana')::date;

          IF rec."currency" IS NULL OR rec."currency" = v_local THEN
            v_rate := 1;
          ELSE
            SELECT er."rate" INTO v_rate
            FROM "exchange_rates" er
            WHERE er."house_id" = rec."house_id"
              AND er."fromCurrency" = rec."currency"
              AND er."toCurrency" = v_local
              AND er."date" <= v_date
            ORDER BY er."date" DESC
            LIMIT 1;

            IF v_rate IS NULL THEN
              SELECT 1 / er."rate" INTO v_rate
              FROM "exchange_rates" er
              WHERE er."house_id" = rec."house_id"
                AND er."fromCurrency" = v_local
                AND er."toCurrency" = rec."currency"
                AND er."date" <= v_date
                AND er."rate" > 0
              ORDER BY er."date" DESC
              LIMIT 1;
            END IF;

            IF v_rate IS NULL THEN
              -- Last resort: earliest later rate. Counted and logged below.
              SELECT er."rate" INTO v_rate
              FROM "exchange_rates" er
              WHERE er."house_id" = rec."house_id"
                AND er."fromCurrency" = rec."currency"
                AND er."toCurrency" = v_local
                AND er."date" > v_date
              ORDER BY er."date" ASC
              LIMIT 1;

              IF v_rate IS NULL THEN
                SELECT 1 / er."rate" INTO v_rate
                FROM "exchange_rates" er
                WHERE er."house_id" = rec."house_id"
                  AND er."fromCurrency" = v_local
                  AND er."toCurrency" = rec."currency"
                  AND er."date" > v_date
                  AND er."rate" > 0
                ORDER BY er."date" ASC
                LIMIT 1;
              END IF;

              IF v_rate IS NOT NULL THEN
                v_fallback := v_fallback + 1;
              END IF;
            END IF;

            IF v_rate IS NULL THEN
              v_unresolved := v_unresolved + 1;
              CONTINUE;
            END IF;
          END IF;

          UPDATE "purchase_items"
          SET "amountLocal" = ROUND(rec."quantity" * rec."unitPrice" * v_rate, 2),
              "exchangeRate" = v_rate
          WHERE "id" = rec."id";
        END LOOP;

        RAISE NOTICE 'purchase_items snapshot backfill (1793200000000): % rows processed, % used the earliest-later fallback rate, % left NULL (no local currency or no rate)',
          v_total, v_fallback, v_unresolved;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "purchase_items" DROP COLUMN IF EXISTS "exchangeRate"`);
    await queryRunner.query(`ALTER TABLE "purchase_items" DROP COLUMN IF EXISTS "amountLocal"`);
  }
}
