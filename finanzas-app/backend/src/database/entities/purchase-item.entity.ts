import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { PurchaseList } from './purchase-list.entity';

export enum PurchaseStatus { PENDING = 'pending', PURCHASED = 'purchased', CANCELLED = 'cancelled' }

@Entity('purchase_items')
export class PurchaseItem {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() name: string;
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 }) quantity: number;
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 }) unitPrice: number;
  @Column({ nullable: true }) currency: string | null;
  /** Frozen local-currency snapshot (S7): quantity * unitPrice * exchangeRate at write time. */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true }) amountLocal: number | null;
  /** Rate to the house local currency on the item's date (1 for local-currency items). */
  @Column({ type: 'decimal', precision: 24, scale: 12, nullable: true }) exchangeRate: number | null;
  @Column({ nullable: true }) lugar: string | null;
  @Column({ type: 'enum', enum: PurchaseStatus, default: PurchaseStatus.PENDING }) status: PurchaseStatus;
  @ManyToOne(() => PurchaseList, list => list.items, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'list_id' }) list: PurchaseList;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
