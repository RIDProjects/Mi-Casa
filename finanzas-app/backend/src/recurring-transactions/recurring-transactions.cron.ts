import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { Repository } from 'typeorm';
import { House } from '../database/entities/house.entity';
import { currentMonthInAppTimezone } from '../common/dates';
import { RecurringTransactionsService } from './recurring-transactions.service';

@Injectable()
export class RecurringTransactionsCronService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RecurringTransactionsCronService.name);

  constructor(
    private readonly recurringService: RecurringTransactionsService,
    @InjectRepository(House) private readonly housesRepo: Repository<House>,
  ) {}

  /**
   * Catch-up on every start/deploy: generation is idempotent per
   * (recurring, month), so missing the day-1 cron while the process was down
   * is repaired without duplicating anything.
   */
  async onApplicationBootstrap(): Promise<void> {
    void this.runForCurrentMonth().catch((e) =>
      this.logger.error(`Generación mensual de recurrentes fallida: ${e.message}`),
    );
  }

  /** Day 1 at 00:30 in America/Havana. Safe to run again at any time. */
  @Cron('30 0 1 * *', { timeZone: 'America/Havana' })
  async handleMonthlyGeneration(): Promise<{ generated: number }> {
    return this.runForCurrentMonth();
  }

  async runForCurrentMonth(now: Date = new Date()): Promise<{ generated: number }> {
    const [year, month] = currentMonthInAppTimezone(now).split('-').map(Number);
    const houses = await this.housesRepo.find({ select: ['id'] });
    let generated = 0;

    for (const house of houses) {
      try {
        const result = await this.recurringService.generateForMonth(house.id, year, month);
        generated += result?.generated ?? 0;
      } catch (e) {
        // One house with bad data must not stop the rest.
        this.logger.error(`Fallo la generación de recurrentes de la casa ${house.id}: ${e.message}`);
      }
    }

    return { generated };
  }
}
