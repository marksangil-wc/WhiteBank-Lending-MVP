import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Applicant } from '../index';
import type { EntityClass } from '../entity-class';

/**
 * A borrower's own sign-in for the customer mobile app (not in the PRD; an add-on channel).
 * One account per applicant. The password is stored only as a salted scrypt hash.
 */
@Entity('customer_accounts')
export class CustomerAccount {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** Lower-cased on write, so sign-in is case-insensitive. */
  @Column({ unique: true }) email!: string;
  @Column() passwordHash!: string;
  @OneToOne(() => Applicant, { eager: true }) @JoinColumn({ name: 'applicantId' }) applicant!: Applicant;
  @Column() applicantId!: string;
  @CreateDateColumn() createdAt!: Date;
}

/** Entities owned by the customer app. ENTITIES in ../index.ts picks them up. */
export const CUSTOMER_ENTITIES: EntityClass[] = [CustomerAccount];
