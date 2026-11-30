import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import type { EntityClass } from '../entity-class';
// ../index imports this file; User is only read lazily (relation callbacks), so the import cycle is safe.
import { User } from '../index';

const centavos = { type: 'bigint' as const };

/** Collateral securing a home loan (PRD F5, COL). One property per application in this MVP. */
@Entity('collateral')
export class Collateral {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) applicationId!: string;
  @Column({ type: 'varchar' }) type!: 'CONDO_UNIT';
  @Column() titleNumber!: string;
  @Column() address!: string;
  /** Developer the payout goes to (named on the offer); booking pays this account, not the borrower. */
  @Column() developerName!: string;
  @Column() developerAccount!: string;
  @Column({ ...centavos, nullable: true }) appraisedValueCentavos!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) appraisedAt!: Date | null;
  @Column({ type: 'varchar', nullable: true }) appraisalReference!: string | null;
  /** Simulated land-registry flags, set by loan operations before booking. */
  @Column({ default: false }) lienRegistered!: boolean;
  @Column({ type: 'varchar', nullable: true }) lienReference!: string | null;
  @Column({ default: false }) insured!: boolean;
  @Column({ type: 'varchar', nullable: true }) insurancePolicy!: string | null;
  @ManyToOne(() => User, { eager: true }) @JoinColumn() registeredBy!: User;
  @CreateDateColumn() createdAt!: Date;
}

/** A case above every individual approver's authority, decided by a quorum of approvers (PRD F5). */
@Entity('committee_reviews')
export class CommitteeReview {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) applicationId!: string;
  @Column({ type: 'int' }) quorum!: number;
  @Column({ type: 'varchar' }) status!: 'OPEN' | 'APPROVED' | 'DECLINED';
  @Column({ ...centavos }) amountCentavos!: string;
  @Column({ type: 'int' }) tenorMonths!: number;
  /** Conditions attached by approving members, combined when the committee approves. */
  @Column({ type: 'text', nullable: true }) conditions!: string | null;
  @Column({ type: 'text', nullable: true }) minutes!: string | null;
  @ManyToOne(() => User, { eager: true }) @JoinColumn() referredBy!: User;
  @CreateDateColumn() createdAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt!: Date | null;
}

/** One vote per member per review, enforced by the unique constraint. */
@Entity('committee_votes')
@Unique(['reviewId', 'memberId'])
export class CommitteeVote {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() reviewId!: string;
  @Column() memberId!: string;
  @ManyToOne(() => User, { eager: true }) @JoinColumn({ name: 'memberId' }) member!: User;
  @Column({ type: 'varchar' }) vote!: 'APPROVE' | 'DECLINE';
  @Column({ type: 'text', nullable: true }) conditions!: string | null;
  @CreateDateColumn() createdAt!: Date;
}

/** Entities owned by the F5 track. Add classes here; ENTITIES in ../index.ts picks them up. */
export const HOME_LOAN_ENTITIES: EntityClass[] = [Collateral, CommitteeReview, CommitteeVote];
