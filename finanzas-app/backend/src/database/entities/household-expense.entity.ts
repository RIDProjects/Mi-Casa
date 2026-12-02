import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { House } from './house.entity';

/**
 * Manual household expenses are only outings now. Market purchases live in the
 * shopping list, and every other expense is a Movimiento. The Postgres enum
 * keeps its old values (dropping enum values is risky); the app just never
 * writes them. Rows that had another category were moved to Salidas and keep
 * the original in `legacyCategory`.
 */
export enum HouseholdCategory {
  SALIDAS = 'Salidas',
}

@Entity('household_expenses')
export class HouseholdExpense {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index()
  @Column({ type: 'date' }) date: string;
  @Column() description: string;
  @Column({ type: 'enum', enum: HouseholdCategory, default: HouseholdCategory.SALIDAS }) category: HouseholdCategory;
  /** Category before the Mercado/Salida cleanup; null for rows created since. */
  @Column({ type: 'varchar', nullable: true }) legacyCategory: string | null;
  @Column('decimal', { precision: 12, scale: 2, default: 0 }) amount: number;
  @Column({ type: 'varchar', length: 3 }) currencyCode: string;
  @Column('decimal', { precision: 24, scale: 12 }) exchangeRate: number;
  @Column('decimal', { precision: 12, scale: 2 }) amountLocal: number;
  @Column({ nullable: true }) place: string | null;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @Index()
  @Column() month: string;
  @Index() @ManyToOne(() => House, { nullable: true, onDelete: 'SET NULL' }) @JoinColumn({ name: 'house_id' }) house: House;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
