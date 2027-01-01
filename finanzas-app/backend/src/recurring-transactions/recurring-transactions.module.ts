import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecurringTransactionsController } from './recurring-transactions.controller';
import { RecurringTransactionsService } from './recurring-transactions.service';
import { RecurringTransactionsCronService } from './recurring-transactions.cron';
import { RecurringTransaction } from '../database/entities/recurring-transaction.entity';
import { RecurringGeneration } from '../database/entities/recurring-generation.entity';
import { Transaction } from '../database/entities/transaction.entity';
import { House } from '../database/entities/house.entity';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([RecurringTransaction, RecurringGeneration, Transaction, House]),
    AuthModule,
  ],
  controllers: [RecurringTransactionsController],
  providers: [RecurringTransactionsService, RecurringTransactionsCronService],
  exports: [RecurringTransactionsService],
})
export class RecurringTransactionsModule {}
