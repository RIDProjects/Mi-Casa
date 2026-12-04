import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToMany, JoinTable } from 'typeorm';
import { Role } from './role.entity';
import { House } from './house.entity';

export type UserPlan = 'free' | 'pro' | 'family';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ unique: true }) email: string;
  @Column() name: string;
  @Column({ select: false }) password: string;
  @Column({ default: true }) isActive: boolean;
  @Column({ type: 'int', default: 0, name: 'token_version' }) tokenVersion: number;
  @Column({ nullable: true, name: 'active_house_id' }) activeHouseId: string | null;
  @Column({ default: 'free' }) plan: UserPlan;
  @Column({ type: 'varchar', length: 2, nullable: true, name: 'country' }) country: string | null;
  @Column({ nullable: true, type: 'timestamp', name: 'last_login_at' }) lastLoginAt: Date | null;
  @Column({ nullable: true, name: 'reset_token', select: false }) resetToken: string | null;
  @Column({ nullable: true, type: 'timestamp', name: 'reset_token_expiry', select: false }) resetTokenExpiry: Date | null;
  @ManyToMany(() => Role, { eager: true }) @JoinTable({ name: 'user_roles' }) roles: Role[];
  @ManyToMany(() => House, house => house.members)
  @JoinTable({
    name: 'user_houses',
    joinColumn: { name: 'user_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'house_id', referencedColumnName: 'id' },
  })
  houses: House[];
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
