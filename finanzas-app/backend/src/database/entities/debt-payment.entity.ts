import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Debt } from './debt.entity';

/**
 * An abono (partial payment) on a debt. `Debt.amount` is always the balance still owed, so every
 * existing total keeps working; this table is only the history that makes "% pagado" possible.
 */
@Entity('debt_payments')
export class DebtPayment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @ManyToOne(() => Debt, { nullable: false, onDelete: 'CASCADE' }) @JoinColumn({ name: 'debt_id' }) debt: Debt;
  @Column({ type: 'decimal', precision: 12, scale: 2 }) amount: number;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @CreateDateColumn() createdAt: Date;
}
