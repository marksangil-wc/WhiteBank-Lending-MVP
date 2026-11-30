import { Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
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

export type IdentityCheckStatus = 'PENDING' | 'PASSED' | 'FAILED';

/**
 * One eKYC session (document scan, liveness, face match) a borrower started in the customer app.
 * Only the outcome is kept: never the selfie video, photos or card images the provider returns.
 */
@Entity('identity_checks')
export class IdentityCheck {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() customerAccountId!: string;
  @Index() @Column() applicantId!: string;
  /** TENCENT_EKYC or SIMULATED_EKYC. */
  @Column({ type: 'varchar' }) provider!: string;
  @Column({ unique: true }) bizToken!: string;
  @Column({ type: 'varchar' }) status!: IdentityCheckStatus;
  @Column({ type: 'int', nullable: true }) errorCode!: number | null;
  @Column({ type: 'varchar', nullable: true }) errorMessage!: string | null;
  @Column({ type: 'real', nullable: true }) similarity!: number | null;
  @Column({ type: 'boolean', nullable: true }) documentPassed!: boolean | null;
  @Column({ type: 'int', default: 0 }) attempts!: number;
  @CreateDateColumn() createdAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) completedAt!: Date | null;
}

/** Entities owned by the customer app. ENTITIES in ../index.ts picks them up. */
export const CUSTOMER_ENTITIES: EntityClass[] = [CustomerAccount, IdentityCheck];
