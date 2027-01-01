import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DEFAULT_APP_TIMEZONE } from '../common/dates';
import { InstallmentRemindersService } from './installment-reminders.service';

/** 08:00 every day (same slot as the upcoming-bills notifier). */
export const INSTALLMENT_REMINDERS_CRON = '0 8 * * *';
/** App timezone for the trigger; the due-day rule itself always uses todayInAppTimezone(). */
export const INSTALLMENT_REMINDERS_CRON_TIMEZONE = process.env.APP_TIMEZONE || DEFAULT_APP_TIMEZONE;

@Injectable()
export class InstallmentRemindersCronService implements OnApplicationBootstrap {
  private readonly logger = new Logger(InstallmentRemindersCronService.name);

  constructor(private readonly remindersService: InstallmentRemindersService) {}

  /**
   * Catch-up on every start/deploy: the job is idempotent per (obligation,
   * month), so a process that was down at 08:00 on a due day still reminds the
   * same day, and a normal start on any other day does nothing.
   */
  onApplicationBootstrap(): void {
    void this.remindersService.runForDay().catch((e) =>
      this.logger.error(`Recordatorios de cuotas fallidos: ${e?.message ?? e}`),
    );
  }

  /** Safe to run again at any time (idempotent by UNIQUE(obligation, month)). */
  @Cron(INSTALLMENT_REMINDERS_CRON, { timeZone: INSTALLMENT_REMINDERS_CRON_TIMEZONE })
  async handleDailyReminders(): Promise<{ created: number }> {
    return this.remindersService.runForDay();
  }
}
