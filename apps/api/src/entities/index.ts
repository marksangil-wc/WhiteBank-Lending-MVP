import {
  Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, OneToOne,
  PrimaryGeneratedColumn, Unique, UpdateDateColumn, VersionColumn,
} from 'typeorm';
import type { ApplicationStatus, Role } from '@whitebank/contracts';

/** Money is always integer centavos in a bigint column, surfaced as a string. */
const centavos = { type: 'bigint' as const };

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) email!: string;
  @Column() name!: string;
  @Column({ type: 'varchar' }) role!: Role;
  /** Approver authority limit; null for other roles. */
  @Column({ ...centavos, nullable: true }) authorityLimitCentavos!: string | null;
}

@Entity('applicants')
export class Applicant {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() fullName!: string;
  @Column({ type: 'date' }) dateOfBirth!: string;
  @Column({ ...centavos }) monthlyIncomeCentavos!: string;
  @Column() employer!: string;
  @Column({ type: 'int' }) employmentMonths!: number;
  /** Key into the simulated bureau/AML fixtures (synthetic data only). */
  @Column() simProfile!: string;
}

@Entity('loan_products')
export class LoanProduct {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) code!: string;
  @Column() name!: string;
  @Column({ ...centavos }) minAmountCentavos!: string;
  @Column({ ...centavos }) maxAmountCentavos!: string;
  @Column({ type: 'int' }) minTenorMonths!: number;
  @Column({ type: 'int' }) maxTenorMonths!: number;
  /** Annual add-on rate in basis points (e.g. 2400 = 24.00% p.a.). */
  @Column({ type: 'int' }) annualRateBps!: number;
  @Column({ ...centavos }) autoApproveLimitCentavos!: string;
  @Column() rulesetVersion!: string;
}

@Entity('applications')
export class Application {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) reference!: string;
  @ManyToOne(() => Applicant, { eager: true }) @JoinColumn() applicant!: Applicant;
  @ManyToOne(() => LoanProduct, { eager: true }) @JoinColumn() product!: LoanProduct;
  @Column({ ...centavos }) amountCentavos!: string;
  @Column({ type: 'int' }) tenorMonths!: number;
  @Column() purpose!: string;
  @Index() @Column({ type: 'varchar' }) status!: ApplicationStatus;
  @ManyToOne(() => User) @JoinColumn() createdBy!: User;
  @VersionColumn() version!: number;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
  @OneToMany(() => DecisionRecord, (d) => d.application) decisions!: DecisionRecord[];
}

/** Immutable. Holds everything needed to reproduce the outcome. */
@Entity('decision_records')
export class DecisionRecord {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Application, (a) => a.decisions) @JoinColumn() application!: Application;
  @Column() rulesetVersion!: string;
  @Column() scorecardVersion!: string;
  @Column({ type: 'jsonb' }) inputs!: Record<string, unknown>;
  @Column({ type: 'jsonb' }) ruleResults!: Array<{ code: string; name: string; outcome: 'PASS' | 'FAIL' | 'REFER'; detail: string }>;
  @Column({ type: 'int', nullable: true }) score!: number | null;
  @Column({ type: 'varchar', nullable: true }) grade!: string | null;
  @Column({ type: 'varchar' }) outcome!: 'AUTO_APPROVE' | 'REFER' | 'AUTO_DECLINE';
  @Column({ type: 'jsonb' }) reasonCodes!: Array<{ code: string; text: string }>;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('recommendations')
export class Recommendation {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Application) @JoinColumn() application!: Application;
  @Column({ type: 'varchar' }) action!: 'APPROVE' | 'DECLINE' | 'COUNTER_OFFER';
  @Column({ ...centavos, nullable: true }) counterAmountCentavos!: string | null;
  @Column({ type: 'int', nullable: true }) counterTenorMonths!: number | null;
  @Column({ type: 'varchar', nullable: true }) overrideReasonCode!: string | null;
  @Column({ type: 'text', nullable: true }) note!: string | null;
  @ManyToOne(() => User) @JoinColumn() preparedBy!: User;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('approvals')
export class Approval {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Application) @JoinColumn() application!: Application;
  @Column({ type: 'varchar' }) decision!: 'APPROVED' | 'DECLINED' | 'ESCALATED';
  @Column({ ...centavos }) approvedAmountCentavos!: string;
  @Column({ type: 'int' }) approvedTenorMonths!: number;
  @ManyToOne(() => User) @JoinColumn() decidedBy!: User;
  @CreateDateColumn() createdAt!: Date;
}

/** One loan account per application, enforced by the unique constraint. */
@Entity('loan_accounts')
export class LoanAccount {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @OneToOne(() => Application) @JoinColumn({ name: 'applicationId' }) application!: Application;
  @Column({ unique: true }) applicationId!: string;
  @Column({ unique: true }) accountNumber!: string;
  @Column({ unique: true }) bookingIdempotencyKey!: string;
  @Column({ ...centavos }) principalCentavos!: string;
  @Column({ ...centavos }) totalInterestCentavos!: string;
  @Column({ type: 'int' }) annualRateBps!: number;
  @Column({ type: 'int' }) tenorMonths!: number;
  @ManyToOne(() => User) @JoinColumn() bookedBy!: User;
  @CreateDateColumn() createdAt!: Date;
  @OneToMany(() => ScheduleLine, (s) => s.loanAccount) schedule!: ScheduleLine[];
}

@Entity('schedule_lines')
@Unique(['loanAccount', 'seq'])
export class ScheduleLine {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => LoanAccount, (l) => l.schedule) @JoinColumn() loanAccount!: LoanAccount;
  @Column({ type: 'int' }) seq!: number;
  @Column({ type: 'date' }) dueDate!: string;
  @Column({ ...centavos }) principalCentavos!: string;
  @Column({ ...centavos }) interestCentavos!: string;
  @Column({ ...centavos }) totalCentavos!: string;
}

@Entity('disbursements')
export class Disbursement {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) loanAccountId!: string;
  @Column({ unique: true }) idempotencyKey!: string;
  @Column({ ...centavos }) amountCentavos!: string;
  @Column() destination!: string;
  @Column() reference!: string;
  @ManyToOne(() => User) @JoinColumn() requestedBy!: User;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('activity_events')
export class ActivityEvent {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() applicationId!: string;
  @Column({ type: 'uuid', nullable: true }) actorId!: string | null; // null = system
  @Column() actorLabel!: string;
  @Column() action!: string;
  @Column({ type: 'varchar', nullable: true }) fromStatus!: string | null;
  @Column({ type: 'varchar', nullable: true }) toStatus!: string | null;
  @Column({ type: 'jsonb', default: {} }) payload!: Record<string, unknown>;
  @CreateDateColumn() createdAt!: Date;
}

export const ENTITIES = [
  User, Applicant, LoanProduct, Application, DecisionRecord, Recommendation,
  Approval, LoanAccount, ScheduleLine, Disbursement, ActivityEvent,
];
