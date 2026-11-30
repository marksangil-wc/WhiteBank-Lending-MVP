import {
  Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, OneToOne,
  PrimaryColumn, PrimaryGeneratedColumn, Unique, UpdateDateColumn, VersionColumn,
} from 'typeorm';
import type { ApplicationStatus, CoreBookingResult, PayslipExtraction, Role, StatementAnalysis } from '@whitebank/contracts';
import type { RulesetParams } from '../decision/decision-engine';
import type { EntityClass } from './entity-class';
import { COLLECTIONS_ENTITIES } from './modules/collections';
import { CUSTOMER_ENTITIES } from './modules/customer';
import { HOME_LOAN_ENTITIES } from './modules/home-loan';
import { INTAKE_ENTITIES } from './modules/intake';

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
  /** Salted scrypt hash. Never selected unless asked for, so it can't leak in a response. */
  @Column({ type: 'varchar', nullable: true, select: false }) passwordHash!: string | null;
}

/** Demo-only operator who can open the role picker and act as any seeded user. Not a lending role. */
@Entity('super_admins')
export class SuperAdmin {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) username!: string;
  @Column({ select: false }) passwordHash!: string;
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
  /** Kill switch (PRD F8): when true, every new decision goes to manual review. */
  @Column({ default: false }) automationPaused!: boolean;
  /** Secured by collateral (PRD F5): needs an appraisal, the LTV rule applies, and lien and insurance gate booking. */
  @Column({ default: false }) secured!: boolean;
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
  /** Borrower consent to checks and data processing, captured with the application (PRD INT-006). */
  @Column({ type: 'varchar', nullable: true }) consentVersion!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) consentGivenAt!: Date | null;
  /** Where the application was captured: by a loan officer, assisted at a branch (PRD F3), email or file intake (F4), or by the borrower in the customer app. */
  @Column({ type: 'varchar', default: 'STAFF' }) channel!: 'STAFF' | 'BRANCH' | 'INTAKE' | 'MOBILE';
  /** Ruleset live when the application was created; in-flight cases keep it after a new version is published (PRD F8). */
  @Column({ type: 'varchar', default: 'ruleset-v1' }) rulesetVersion!: string;
  /** Income confirmed by staff from the payslip, when one was scanned (PRD F3). */
  @Column({ ...centavos, nullable: true }) verifiedIncomeCentavos!: string | null;
  /** When the case was referred; the review SLA (1 business day, PRD §3) runs from here. */
  @Column({ type: 'timestamptz', nullable: true }) referredAt!: Date | null;
  /** Staff user who captured it; null when the borrower requested it in the customer app. */
  @ManyToOne(() => User, { nullable: true }) @JoinColumn() createdBy!: User | null;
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
  /** Outcome the shadow ruleset would have produced (PRD F8); never affects the case. */
  /**
   * Outcome the shadow ruleset would have produced, and the live ruleset's outcome on the same inputs
   * (both with automation on), so the agreement report compares thresholds only.
   */
  @Column({ type: 'jsonb', nullable: true }) shadow!: { version: string; outcome: string; score: number | null; reasonCodes: string[]; baselineVersion?: string; baselineOutcome?: string } | null;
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

/** OCR extraction of a scanned payslip (PRD F3). */
@Entity('document_extractions')
export class DocumentExtraction {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() applicationId!: string;
  @Column() documentType!: 'PAYSLIP';
  @Column({ type: 'jsonb' }) extraction!: PayslipExtraction;
  @Column() mismatch!: boolean;
  @ManyToOne(() => User, { eager: true }) @JoinColumn() capturedBy!: User;
  @CreateDateColumn() createdAt!: Date;
}

/** Versioned policy thresholds with maker-checker publishing (PRD F8, P1). */
@Entity('rulesets')
// The database itself guarantees one LIVE and at most one SHADOW ruleset, even under concurrent approvals.
@Index('UQ_rulesets_one_active_per_status', ['status'], { unique: true, where: `"status" IN ('LIVE', 'SHADOW')` })
export class Ruleset {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) version!: string;
  @Column({ type: 'jsonb' }) params!: RulesetParams;
  @Column({ type: 'varchar' }) status!: 'DRAFT' | 'PENDING_APPROVAL' | 'SHADOW' | 'LIVE' | 'RETIRED' | 'REJECTED';
  @Column({ type: 'text', default: '' }) notes!: string;
  @Column({ type: 'jsonb', nullable: true }) testReport!: Record<string, unknown> | null;
  @ManyToOne(() => User, { nullable: true, eager: true }) @JoinColumn() createdBy!: User | null;
  @ManyToOne(() => User, { nullable: true, eager: true }) @JoinColumn() approvedBy!: User | null;
  @Column({ type: 'timestamptz', nullable: true }) approvedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}

/** Audit trail for configuration changes (rulesets, kill switch) — the case history's equivalent for config. */
@Entity('config_events')
export class ConfigEvent {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() action!: string;
  @Column() actorLabel!: string;
  @Column({ type: 'uuid', nullable: true }) actorId!: string | null;
  @Column({ type: 'jsonb', default: {} }) payload!: Record<string, unknown>;
  @CreateDateColumn() createdAt!: Date;
}

/** A loan officer's request for more information (PRD WF-006), e.g. bank statements. */
@Entity('information_requests')
export class InformationRequest {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() applicationId!: string;
  @Column() item!: string;
  @Column({ type: 'int' }) months!: number;
  @Column({ type: 'varchar' }) status!: 'OPEN' | 'RECEIVED';
  @Column({ type: 'jsonb', nullable: true }) analysis!: StatementAnalysis | null;
  @ManyToOne(() => User, { eager: true }) @JoinColumn() requestedBy!: User;
  @CreateDateColumn() requestedAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) receivedAt!: Date | null;
}

/** Raised automatically when sanctions screening hits (PRD F6, CMP-005). Compliance reviews; the case stays read-only. */
@Entity('compliance_escalations')
export class ComplianceEscalation {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) applicationId!: string;
  @Column({ type: 'jsonb' }) reasonCodes!: Array<{ code: string; text: string }>;
  @Column({ type: 'jsonb' }) watchlist!: string[];
  @Column({ type: 'varchar' }) status!: 'OPEN' | 'REVIEWED';
  @Column({ type: 'text', nullable: true }) reviewNote!: string | null;
  @ManyToOne(() => User, { nullable: true, eager: true }) @JoinColumn() reviewedBy!: User | null;
  @Column({ type: 'timestamptz', nullable: true }) reviewedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}

/** The offer the borrower accepted: final terms, the Truth-in-Lending style disclosure, and the e-signature. */
@Entity('offers')
export class Offer {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) applicationId!: string;
  @Column({ ...centavos }) principalCentavos!: string;
  @Column({ type: 'int' }) tenorMonths!: number;
  @Column({ type: 'int' }) annualRateBps!: number;
  @Column({ ...centavos }) instalmentCentavos!: string;
  @Column({ ...centavos }) totalInterestCentavos!: string;
  @Column({ ...centavos }) totalRepayableCentavos!: string;
  /** Effective annual rate in basis points (monthly compounding of the nominal rate). */
  @Column({ type: 'int' }) effectiveAnnualRateBps!: number;
  @Column() disclosureVersion!: string;
  @Column() documentHash!: string;
  @Column() envelopeId!: string;
  @Column({ type: 'timestamptz' }) signedAt!: Date;
  @ManyToOne(() => User, { eager: true }) @JoinColumn() sentBy!: User;
  @CreateDateColumn() createdAt!: Date;
}

/** SIMULATOR STORAGE — stands in for the e-signature provider's records. */
@Entity('sim_esign_envelopes')
export class SimESignEnvelope {
  @PrimaryColumn() idempotencyKey!: string;
  @Column({ unique: true }) applicationId!: string;
  @Column() envelopeId!: string;
  @Column() documentHash!: string;
  @Column({ type: 'timestamptz' }) signedAt!: Date;
}

/** Step 1 of the two-person booking: prepared by one ops user, confirmed by another. */
@Entity('booking_requests')
export class BookingRequest {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) applicationId!: string;
  @Column({ ...centavos }) principalCentavos!: string;
  @Column({ type: 'int' }) tenorMonths!: number;
  @Column({ type: 'int' }) annualRateBps!: number;
  @Column({ type: 'date' }) firstDueDate!: string;
  @Column() destinationAccount!: string;
  @ManyToOne(() => User, { eager: true }) @JoinColumn() preparedBy!: User;
  @CreateDateColumn() createdAt!: Date;
}

/**
 * SIMULATOR STORAGE — stands in for the core banking system's own database.
 * Lending never reads it directly; only the simulated core adapter does.
 */
@Entity('sim_core_loans')
export class SimCoreLoan {
  @PrimaryColumn() idempotencyKey!: string;
  @Column({ unique: true }) applicationId!: string;
  @Column({ unique: true }) accountNumber!: string;
  @Column({ type: 'jsonb' }) result!: CoreBookingResult;
  @CreateDateColumn() createdAt!: Date;
}

/** SIMULATOR STORAGE — stands in for the payment rail's records. */
@Entity('sim_disbursements')
export class SimDisbursement {
  @PrimaryColumn() idempotencyKey!: string;
  @Column({ unique: true }) accountNumber!: string;
  @Column() reference!: string;
  @Column({ ...centavos }) amountCentavos!: string;
  @CreateDateColumn() createdAt!: Date;
}

const CORE_ENTITIES: EntityClass[] = [
  User, SuperAdmin, Applicant, LoanProduct, Application, DecisionRecord, Recommendation,
  Approval, LoanAccount, ScheduleLine, Disbursement, ActivityEvent,
  BookingRequest, SimCoreLoan, SimDisbursement, Offer, SimESignEnvelope,
  InformationRequest, ComplianceEscalation, DocumentExtraction, Ruleset, ConfigEvent,
];

/** Every entity: the core set plus each track's own list (entities/modules/*), so tracks never edit this line. */
export const ENTITIES: EntityClass[] = [...CORE_ENTITIES, ...INTAKE_ENTITIES, ...HOME_LOAN_ENTITIES, ...COLLECTIONS_ENTITIES, ...CUSTOMER_ENTITIES];
