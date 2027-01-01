import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { House } from './house.entity';

/** Obligation kinds covered by the monthly reminder (S13). */
export enum ObligationType {
  CUOTA = 'cuota',
  LOAN = 'loan',
  DEBT = 'debt',
  CARD_MINIMUM = 'card_minimum',
}

export enum ConfirmationStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  DISMISSED = 'dismissed',
}

/**
 * One monthly payment reminder per (obligation, month) and its answer: pending
 * until the user confirms ("Lo pagué") or dismisses ("No lo pagué"). The unique
 * constraint is the source of truth for idempotency: the daily job can run any
 * number of times and only ever creates one row per obligation and month, and a
 * confirmation can only be claimed once (the winner registers the real payment
 * through the obligation's own service).
 */
@Entity('installment_confirmations')
@Unique('UQ_installment_confirmations_obligation_month', ['obligationType', 'obligationId', 'month'])
export class InstallmentConfirmation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'house_id', type: 'uuid' })
  houseId: string;

  @Index()
  @ManyToOne(() => House, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'house_id', foreignKeyConstraintName: 'FK_installment_confirmations_house' })
  house: House;

  /** cuota | loan | debt | card_minimum (varchar keeps the migration free of PG enum types). */
  @Column({ type: 'varchar', length: 20 })
  obligationType: ObligationType;

  @Column({ name: 'obligation_id', type: 'uuid' })
  obligationId: string;

  /** YYYY-MM of the due date in America/Havana (app timezone). */
  @Column({ type: 'varchar', length: 7 })
  month: string;

  /** Name shown to the user ("Vence hoy: <label> ..."). */
  @Column({ type: 'varchar', nullable: true })
  label: string | null;

  /** Amount (house local currency) frozen on the due day; what gets paid if confirmed. */
  @Column({ name: 'amount_local', type: 'decimal', precision: 12, scale: 2 })
  amountLocal: number;

  @Index()
  @Column({ type: 'varchar', length: 16, default: ConfirmationStatus.PENDING })
  status: ConfirmationStatus;

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  /** Ids of the payment row created by the confirmation (debt_payments id, loan/card id, ...). */
  @Column({ name: 'payment_reference', type: 'jsonb', nullable: true })
  paymentReference: Record<string, any> | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
