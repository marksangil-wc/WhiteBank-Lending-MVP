import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../index';
import type { EntityClass } from '../entity-class';

export type IntakeRowStatus = 'CREATED' | 'DUPLICATE' | 'INVALID';

/** Fields read from one CSV row; money already converted to integer centavos. */
export interface IntakeParsedRow {
  fullName: string; dateOfBirth: string; amountCentavos: string | null; tenorMonths: number | null; purpose: string;
}

/** One uploaded file of email or file intake (PRD F4). */
@Entity('intake_batches')
export class IntakeBatch {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() filename!: string;
  @ManyToOne(() => User, { eager: true }) @JoinColumn() uploadedBy!: User;
  @Column({ type: 'int' }) totalRows!: number;
  @Column({ type: 'int' }) createdCount!: number;
  @Column({ type: 'int' }) duplicateCount!: number;
  @Column({ type: 'int' }) invalidCount!: number;
  @CreateDateColumn() createdAt!: Date;
  @OneToMany(() => IntakeRow, (r) => r.batch) rows!: IntakeRow[];
}

/** The outcome of one CSV row: a draft was created, or why not. */
@Entity('intake_rows')
export class IntakeRow {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @ManyToOne(() => IntakeBatch, (b) => b.rows, { onDelete: 'CASCADE' }) @JoinColumn() batch!: IntakeBatch;
  @Column({ type: 'int' }) rowNumber!: number;
  @Column({ type: 'text' }) raw!: string;
  @Column({ type: 'jsonb', nullable: true }) parsed!: IntakeParsedRow | null;
  @Column({ type: 'varchar' }) status!: IntakeRowStatus;
  @Column({ type: 'jsonb', default: [] }) errors!: string[];
  /** The draft created from this row, or for a duplicate the open application it matched. */
  @Column({ type: 'uuid', nullable: true }) applicationId!: string | null;
}

/** Entities owned by the F4 track. Add classes here; ENTITIES in ../index.ts picks them up. */
export const INTAKE_ENTITIES: EntityClass[] = [IntakeBatch, IntakeRow];
