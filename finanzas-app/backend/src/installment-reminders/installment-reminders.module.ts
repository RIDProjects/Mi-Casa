import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InstallmentConfirmation } from '../database/entities/installment-confirmation.entity';
import { House } from '../database/entities/house.entity';
import { AuthModule } from '../auth/auth.module';
import { CuotasModule } from '../cuotas/cuotas.module';
import { LoansModule } from '../loans/loans.module';
import { DebtsModule } from '../debts/debts.module';
import { CreditCardsModule } from '../credit-cards/credit-cards.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { InstallmentRemindersController } from './installment-reminders.controller';
import { InstallmentRemindersService } from './installment-reminders.service';
import { InstallmentRemindersCronService } from './installment-reminders.cron';

@Module({
  imports: [
    TypeOrmModule.forFeature([InstallmentConfirmation, House]),
    AuthModule,
    CuotasModule,
    LoansModule,
    DebtsModule,
    CreditCardsModule,
    NotificationsModule,
  ],
  controllers: [InstallmentRemindersController],
  providers: [InstallmentRemindersService, InstallmentRemindersCronService],
  exports: [InstallmentRemindersService],
})
export class InstallmentRemindersModule {}
