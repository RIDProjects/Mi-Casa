import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Unique,
} from 'typeorm';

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

  /** YYYY-MM in the app timezone (America/Havana by default). */
  @Column({ type: 'varchar', length: 7 })
  month: string;

  @Column({ name: 'transaction_id', type: 'uuid', nullable: true })
  transactionId: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
