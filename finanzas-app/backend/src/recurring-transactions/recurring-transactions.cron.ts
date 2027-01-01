import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { Repository } from 'typeorm';
import { House } from '../database/entities/house.entity';
import { currentMonthInAppTimezone, DEFAULT_APP_TIMEZONE } from '../common/dates';
import { GenerateForMonthOptions, RecurringTransactionsService } from './recurring-transactions.service';

/**
 * Cron timezone from the app timezone config (APP_TIMEZONE, default
 * America/Havana) so the monthly job fires on day 1 in the same calendar the
 * rest of the app uses. An invalid value falls back to the default, matching
 * common/dates.ts.
 */
export function recurringCronTimeZone(): string {
  const zone = process.env.APP_TIMEZONE;
  if (!zone) return DEFAULT_APP_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return zone;
  } catch {
    return DEFAULT_APP_TIMEZONE;
  }
}

/** Used only by the start-up catch-up; see generateForMonth's option docs. */
const CATCH_UP_OPTIONS: GenerateForMonthOptions = { onlyCreatedBeforeMonth: true };

@Injectable()
export class RecurringTransactionsCronService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RecurringTransactionsCronService.name);

  constructor(
    private readonly recurringService: RecurringTransactionsService,
    @InjectRepository(House) private readonly housesRepo: Repository<House>,
  ) {}

  /**
   * Catch-up on every start/deploy is intentionally narrower than the day-1
   * cron: it only generates the current Havana month for active recurring
   * items that existed before the first day of that month. Items created or
   * reactivated mid-month are left for the user's manual generate (or next
   * month's cron), so a restart never adds surprise entries. Generation is
   * idempotent per (recurring, month), so a missed day-1 cron is repaired
   * without duplicating anything.
   */
  async onApplicationBootstrap(): Promise<void> {
    void this.runForCurrentMonth(new Date(), CATCH_UP_OPTIONS).catch((e) =>
      this.logger.error(`Generación mensual de recurrentes fallida: ${e.message}`),
    );
  }

  /**
   * Day 1 at 00:30 in the app timezone (APP_TIMEZONE, default
   * America/Havana). Generates for every active item, including those created
   * or reactivated mid-previous-month. Safe to run again at any time.
   */
  @Cron('30 0 1 * *', { timeZone: recurringCronTimeZone() })
  async handleMonthlyGeneration(): Promise<{ generated: number }> {
    return this.runForCurrentMonth();
  }

  async runForCurrentMonth(
    now: Date = new Date(),
    options: GenerateForMonthOptions = {},
  ): Promise<{ generated: number }> {
    const [year, month] = currentMonthInAppTimezone(now).split('-').map(Number);
    const houses = await this.housesRepo.find({ select: ['id'] });
    let generated = 0;

    for (const house of houses) {
      try {
        const result = options.onlyCreatedBeforeMonth
          ? await this.recurringService.generateForMonth(house.id, year, month, options)
          : await this.recurringService.generateForMonth(house.id, year, month);
        generated += result?.generated ?? 0;
      } catch (e) {
        // One house with bad data must not stop the rest.
        this.logger.error(`Fallo la generación de recurrentes de la casa ${house.id}: ${e.message}`);
      }
    }

    return { generated };
  }
}
