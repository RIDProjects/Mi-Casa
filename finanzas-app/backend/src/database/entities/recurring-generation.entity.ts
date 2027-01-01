import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Unique,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { RecurringTransaction } from './recurring-transaction.entity';
import { Transaction } from './transaction.entity';

/**
 * Durable per-(recurring transaction, month) marker. The unique constraint is
 * the source of truth for idempotent recurring generation: the marker and the
 * generated transaction are written in the same DB transaction, so concurrent
 * requests or a crash mid-way can never create two transactions for a month.
 */
@Entity('recurring_generations')
@Unique('UQ_recurring_generations_recurring_month', ['recurringId', 'month'])
export class RecurringGeneration {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'recurring_id', type: 'uuid' })
  recurringId: string;

  /**
   * Declared as relations so TypeORM synchronize (dev) keeps the two foreign
   * keys the migration creates; the migration stays the source of truth for
   * the exact constraint names and delete behaviour.
   */
  @ManyToOne(() => RecurringTransaction, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'recurring_id',
    foreignKeyConstraintName: 'FK_recurring_generations_recurring',
  })
  recurring: RecurringTransaction;

  /** YYYY-MM in the app timezone (America/Havana by default). */
  @Column({ type: 'varchar', length: 7 })
  month: string;

  @Column({ name: 'transaction_id', type: 'uuid', nullable: true })
  transactionId: string | null;

  @ManyToOne(() => Transaction, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'transaction_id',
    foreignKeyConstraintName: 'FK_recurring_generations_transaction',
  })
  transaction: Transaction | null;

  @CreateDateColumn()
  createdAt: Date;
}
