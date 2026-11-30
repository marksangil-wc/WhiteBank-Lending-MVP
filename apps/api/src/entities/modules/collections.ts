import {
  Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, Unique, UpdateDateColumn, VersionColumn,
} from 'typeorm';
import type { ReminderChannel, RestructureResult, ServicingLine } from '@whitebank/contracts';
import type { EntityClass } from '../entity-class';

/** Money is always integer centavos in a bigint column, surfaced as a string. */
const centavos = { type: 'bigint' as const };

export type Bucket = '1-30' | '31-60' | '61-90' | '90+';
export type CaseStatus = 'OPEN' | 'CURED' | 'RESTRUCTURED' | 'WRITTEN_OFF';

/** SIMULATOR STORAGE — the core's servicing records: one row per instalment per schedule generation. */
@Entity('sim_servicing_lines')
@Unique(['accountNumber', 'generation', 'seq'])
export class SimServicingLine {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() accountNumber!: string;
  @Column({ type: 'int' }) generation!: number;
  @Column({ type: 'int' }) seq!: number;
  @Column({ type: 'date' }) dueDate!: string;
  @Column({ ...centavos }) principalCentavos!: string;
  @Column({ ...centavos }) interestCentavos!: string;
  @Column({ ...centavos }) totalCentavos!: string;
  /** Explicit payments received for a missed instalment. Instalments not marked missed are settled by auto-debit on their due date. */
  @Column({ ...centavos, default: '0' }) paidCentavos!: string;
  /** The auto-debit for this instalment failed. */
  @Column({ default: false }) missed!: boolean;
  /** Replaced by a restructure. */
  @Column({ default: false }) closed!: boolean;
}

/** SIMULATOR STORAGE — the core's business date ("as-of"), set from the demo controls. */
@Entity('sim_servicing_clock')
export class SimServicingClock {
  @PrimaryColumn({ type: 'int' }) id!: number;
  @Column({ type: 'date' }) asOf!: string;
}

/** SIMULATOR STORAGE — restructures the core has applied, keyed for idempotent retries. */
@Entity('sim_servicing_restructures')
export class SimServicingRestructure {
  @PrimaryColumn() idempotencyKey!: string;
  @Column() accountNumber!: string;
  @Column({ type: 'jsonb' }) result!: RestructureResult;
  @CreateDateColumn() createdAt!: Date;
}

/** SIMULATOR STORAGE — messages the reminder gateway accepted, keyed for idempotent retries. */
@Entity('sim_reminders')
export class SimReminder {
  @PrimaryColumn() idempotencyKey!: string;
  @Column() reference!: string;
  @CreateDateColumn() createdAt!: Date;
}

/** One collection case per delinquent loan account; reopened if the loan falls behind again. */
@Entity('collection_cases')
export class CollectionCase {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) loanAccountId!: string;
  @Index() @Column() applicationId!: string;
  @Column() accountNumber!: string;
  @Column() borrowerName!: string;
  @Index() @Column({ type: 'varchar' }) status!: CaseStatus;
  @Column({ type: 'int' }) dpd!: number;
  @Column({ type: 'varchar', nullable: true }) bucket!: Bucket | null;
  /** Unpaid amount of missed instalments. */
  @Column({ ...centavos }) overdueCentavos!: string;
  @Column({ ...centavos }) outstandingPrincipalCentavos!: string;
  @Column({ type: 'date' }) asOf!: string;
  @VersionColumn() version!: number;
  @CreateDateColumn() openedAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

/** Collector actions on a case. CALL is a contact attempt (contact rules apply). */
@Entity('collection_actions')
export class CollectionAction {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() caseId!: string;
  @Column({ type: 'varchar' }) type!: 'CALL' | 'PROMISE_TO_PAY' | 'NOTE';
  @Column({ type: 'varchar', nullable: true }) outcome!: string | null;
  @Column({ ...centavos, nullable: true }) promiseAmountCentavos!: string | null;
  @Column({ type: 'date', nullable: true }) promiseDate!: string | null;
  @Column({ type: 'text', nullable: true }) note!: string | null;
  @Column({ type: 'uuid' }) actorId!: string;
  @Column() actorName!: string;
  @Column({ type: 'timestamptz' }) occurredAt!: Date;
  /** Calendar day in Asia/Manila, for the daily contact cap. */
  @Column({ type: 'date' }) contactDay!: string;
}

/** Delivery log of reminders sent through the reminders port: at most one per case, channel and day. */
@Entity('reminder_deliveries')
@Unique(['caseId', 'channel', 'sentOn'])
export class ReminderDelivery {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() caseId!: string;
  @Column({ type: 'varchar' }) channel!: ReminderChannel;
  @Column() template!: string;
  @Column({ type: 'varchar' }) bucket!: Bucket;
  @Column({ type: 'date' }) sentOn!: string;
  @Column({ type: 'varchar' }) status!: 'SENT' | 'FAILED';
  @Column({ type: 'varchar', nullable: true }) reference!: string | null;
  @Column({ type: 'varchar', nullable: true }) error!: string | null;
  @Column({ type: 'int', default: 1 }) attempts!: number;
  @UpdateDateColumn() updatedAt!: Date;
}

/** Restructuring proposal (maker) and its approval and rebooking (checker). */
@Entity('restructure_proposals')
export class RestructureProposal {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() caseId!: string;
  @Column({ type: 'varchar' }) status!: 'PENDING' | 'REJECTED' | 'BOOKED';
  @Column({ ...centavos }) principalCentavos!: string;
  @Column({ type: 'int' }) tenorMonths!: number;
  @Column({ type: 'int' }) annualRateBps!: number;
  @Column({ type: 'date' }) firstDueDate!: string;
  @Column({ type: 'text' }) reason!: string;
  @Column({ type: 'uuid' }) proposedById!: string;
  @Column() proposedByName!: string;
  @Column({ type: 'uuid', nullable: true }) decidedById!: string | null;
  @Column({ type: 'varchar', nullable: true }) decidedByName!: string | null;
  @Column({ type: 'text', nullable: true }) decisionNote!: string | null;
  @Column({ type: 'varchar', unique: true, nullable: true }) approvalIdempotencyKey!: string | null;
  @Column({ type: 'int', nullable: true }) generation!: number | null;
  @Column({ type: 'jsonb', nullable: true }) closedLines!: ServicingLine[] | null;
  @Column({ type: 'jsonb', nullable: true }) newSchedule!: RestructureResult['newSchedule'] | null;
  @CreateDateColumn() createdAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt!: Date | null;
}

/** Write-off recommended by a collector and approved by an approver within authority. */
@Entity('write_offs')
export class WriteOff {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() caseId!: string;
  /** Outstanding principal when recommended; staleness is judged on it (arrears interest moves as instalments are missed). */
  @Column({ type: 'bigint', nullable: true }) principalCentavos!: string | null;
  @Column({ type: 'varchar' }) status!: 'RECOMMENDED' | 'APPROVED' | 'REJECTED';
  @Column({ ...centavos }) amountCentavos!: string;
  @Column({ type: 'text' }) reason!: string;
  @Column({ type: 'uuid' }) recommendedById!: string;
  @Column() recommendedByName!: string;
  @Column({ type: 'uuid', nullable: true }) decidedById!: string | null;
  @Column({ type: 'varchar', nullable: true }) decidedByName!: string | null;
  @Column({ type: 'text', nullable: true }) decisionNote!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt!: Date | null;
}

/** Money recovered after a write-off. */
@Entity('recoveries')
export class Recovery {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() writeOffId!: string;
  @Column({ unique: true }) idempotencyKey!: string;
  @Column({ ...centavos }) amountCentavos!: string;
  @Column({ type: 'date' }) receivedOn!: string;
  @Column({ type: 'text', nullable: true }) note!: string | null;
  @Column({ type: 'uuid' }) recordedById!: string;
  @Column() recordedByName!: string;
  @CreateDateColumn() createdAt!: Date;
}

/** Entities owned by the F7 track. Add classes here; ENTITIES in ../index.ts picks them up. */
export const COLLECTIONS_ENTITIES: EntityClass[] = [
  SimServicingLine, SimServicingClock, SimServicingRestructure, SimReminder,
  CollectionCase, CollectionAction, ReminderDelivery, RestructureProposal, WriteOff, Recovery,
];
