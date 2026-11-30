import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not } from 'typeorm';
import type { ApplicationStatus } from '@whitebank/contracts';
import { AuthUser } from '../auth/auth.guard';
import { Applicant, Application, LoanProduct, User } from '../entities';
import { IntakeBatch, IntakeRow, IntakeRowStatus } from '../entities/modules/intake';
import { ApplicationsService, productLimitErrors } from '../applications/applications.service';
import { headerIndex, MAX_ROWS, parseCsv, readRow, RowFields } from './parse';
import { VISIBLE_STATUSES } from '../workflow/state-machine';

/** Intake files apply for the standard personal loan; the product is not a column in the file. */
export const INTAKE_PRODUCT_CODE = 'PL-STD';
/** An application in any other status is still open, so a second one for the same borrower is a duplicate (PRD INT-007). */
const CLOSED: ApplicationStatus[] = ['WITHDRAWN', 'DECLINED', 'AUTO_DECLINED', 'DISBURSED'];

@Injectable()
export class IntakeService {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly applications: ApplicationsService) {}

  /** PRD F4: parses a CSV, creates a DRAFT (without consent) per valid row, and records every row's outcome. */
  async upload(filename: string, csv: string, user: AuthUser) {
    let records: string[][];
    let idx: ReturnType<typeof headerIndex>;
    try {
      records = parseCsv(csv);
      if (records.length < 2) throw new Error('The file has no data rows');
      idx = headerIndex(records[0]);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const data = records.slice(1);
    if (data.length > MAX_ROWS) throw new BadRequestException(`The file has ${data.length} rows; at most ${MAX_ROWS} are accepted per upload`);

    const batchId = await this.ds.transaction(async (m) => {
      const product = await m.findOneByOrFail(LoanProduct, { code: INTAKE_PRODUCT_CODE });
      const batch = await m.save(IntakeBatch, m.create(IntakeBatch, {
        filename, uploadedBy: { id: user.id } as User, totalRows: data.length, createdCount: 0, duplicateCount: 0, invalidCount: 0,
      }));
      const counts: Record<IntakeRowStatus, number> = { CREATED: 0, DUPLICATE: 0, INVALID: 0 };
      for (const [i, record] of data.entries()) {
        const outcome = await this.processRow(m, record, idx, product, user, batch.id);
        counts[outcome.status]++;
        await m.save(IntakeRow, m.create(IntakeRow, { batch: { id: batch.id } as IntakeBatch, rowNumber: i + 1, raw: record.join(','), ...outcome }));
      }
      await m.update(IntakeBatch, { id: batch.id }, { createdCount: counts.CREATED, duplicateCount: counts.DUPLICATE, invalidCount: counts.INVALID });
      return batch.id;
    });
    return this.get(batchId);
  }

  private async processRow(m: EntityManager, record: string[], idx: ReturnType<typeof headerIndex>, product: LoanProduct, user: AuthUser, batchId: string) {
    const { fields, errors } = readRow(record, idx);
    const parsed = fields;
    if (fields.amountCentavos && fields.tenorMonths) errors.push(...productLimitErrors(product, BigInt(fields.amountCentavos), fields.tenorMonths));
    if (errors.length) return { status: 'INVALID' as const, parsed, errors, applicationId: null };

    const applicant = await this.matchApplicant(m, fields);
    if (!applicant) return { status: 'INVALID' as const, parsed, errors: ['Not a WhiteBank customer: no applicant matches this name and date of birth'], applicationId: null };

    // Lock the borrower so two uploads cannot both create a draft for them.
    await m.findOne(Applicant, { where: { id: applicant.id }, lock: { mode: 'pessimistic_write' } });
    const open = await m.findOne(Application, {
      where: { applicant: { id: applicant.id }, product: { id: product.id }, status: Not(In(CLOSED)) }, loadEagerRelations: false, order: { createdAt: 'ASC' },
    });
    if (open) {
      // Only name the other application if the uploader's role could see it anyway (no leak past VISIBLE_STATUSES).
      const visible = VISIBLE_STATUSES[user.role].includes(open.status);
      return {
        status: 'DUPLICATE' as const, parsed,
        errors: [visible ? `Already has an open application (${open.reference}, ${open.status})` : 'Already has an open application for this product'],
        applicationId: visible ? open.id : null,
      };
    }

    const app = await this.applications.insertDraft(m, {
      applicant, product, amountCentavos: fields.amountCentavos as string, tenorMonths: fields.tenorMonths as number, purpose: fields.purpose,
    }, user, { channel: 'INTAKE', consent: false, payload: { intakeBatchId: batchId } });
    return { status: 'CREATED' as const, parsed, errors: [], applicationId: app.id };
  }

  /** Exact match on date of birth and on the name ignoring case and spacing; two matches are treated as no match. */
  private async matchApplicant(m: EntityManager, f: RowFields) {
    const found = await m.createQueryBuilder(Applicant, 'a')
      .where(`LOWER(REGEXP_REPLACE(TRIM(a."fullName"), '\\s+', ' ', 'g')) = LOWER(:name)`, { name: f.fullName })
      .andWhere('a."dateOfBirth" = :dob', { dob: f.dateOfBirth })
      .getMany();
    return found.length === 1 ? found[0] : null;
  }

  list() {
    return this.ds.getRepository(IntakeBatch).find({ order: { createdAt: 'DESC' }, take: 50 });
  }

  async get(id: string) {
    const batch = await this.ds.getRepository(IntakeBatch).findOne({ where: { id } });
    if (!batch) throw new NotFoundException('Batch not found');
    const rows = await this.ds.getRepository(IntakeRow).find({ where: { batch: { id } }, order: { rowNumber: 'ASC' } });
    const ids = rows.map((r) => r.applicationId).filter((x): x is string => !!x);
    const apps = ids.length ? await this.ds.getRepository(Application).find({ where: { id: In(ids) }, loadEagerRelations: false }) : [];
    const ref = new Map(apps.map((a) => [a.id, a.reference]));
    return { batch, rows: rows.map((r) => ({ ...r, applicationReference: r.applicationId ? ref.get(r.applicationId) ?? null : null })) };
  }
}
