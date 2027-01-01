import 'reflect-metadata';
import { SCHEDULE_CRON_OPTIONS } from '@nestjs/schedule/dist/schedule.constants';
import { getMetadataArgsStorage } from 'typeorm';
import {
  INSTALLMENT_REMINDERS_CRON,
  INSTALLMENT_REMINDERS_CRON_TIMEZONE,
  InstallmentRemindersCronService,
} from './installment-reminders.cron';
import { InstallmentConfirmation } from '../database/entities/installment-confirmation.entity';

describe('InstallmentRemindersCronService daily job (S13)', () => {
  it('runs every day at 08:00 in the app timezone (America/Havana by default)', () => {
    const options = Reflect.getMetadata(
      SCHEDULE_CRON_OPTIONS,
      InstallmentRemindersCronService.prototype.handleDailyReminders,
    );
    expect(INSTALLMENT_REMINDERS_CRON).toBe('0 8 * * *');
    expect(INSTALLMENT_REMINDERS_CRON_TIMEZONE).toBe(process.env.APP_TIMEZONE || 'America/Havana');
    expect(options).toMatchObject({ cronTime: '0 8 * * *', timeZone: INSTALLMENT_REMINDERS_CRON_TIMEZONE });
  });

  it('delegates to the idempotent runForDay and keeps running when it fails', async () => {
    const runForDay = jest.fn().mockResolvedValue({ created: 1 });
    const cron = new InstallmentRemindersCronService({ runForDay } as any);

    await expect(cron.handleDailyReminders()).resolves.toEqual({ created: 1 });
    expect(runForDay).toHaveBeenCalledTimes(1);

    runForDay.mockRejectedValueOnce(new Error('boom'));
    expect(() => cron.onApplicationBootstrap()).not.toThrow();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(runForDay).toHaveBeenCalledTimes(2);
  });
});

describe('InstallmentConfirmation entity unique constraint (S13)', () => {
  it('is unique per (obligationType, obligationId, month) — the job and confirm idempotency guard', () => {
    const uniques = getMetadataArgsStorage().uniques.filter((u) => u.target === InstallmentConfirmation);
    expect(uniques).toHaveLength(1);
    expect((uniques[0].columns as string[]).slice().sort()).toEqual(['month', 'obligationId', 'obligationType']);
  });
});
