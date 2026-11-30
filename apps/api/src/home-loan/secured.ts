import { ConflictException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { EntityManager } from 'typeorm';
import type { Application, Disbursement } from '../entities';
import { Collateral } from '../entities/modules/home-loan';

/**
 * Secured-loan hooks the shared submit and booking flows call. Each one is a no-op for unsecured products,
 * so personal loans behave exactly as before.
 */

/** Submit of a secured application needs an appraised collateral; its value goes into the decision inputs. */
export async function appraisedValueForSubmit(m: EntityManager, app: Application): Promise<string | null> {
  if (!app.product.secured) return null;
  const c = await m.findOne(Collateral, { where: { applicationId: app.id } });
  if (!c?.appraisedValueCentavos) {
    throw new ConflictException({ statusCode: 409, error: 'APPRAISAL_REQUIRED', message: 'Secured loan: register the collateral and get an appraisal before submitting' });
  }
  return c.appraisedValueCentavos;
}

/** Extra pre-booking checklist items for secured loans: appraisal, lien, insurance and a developer payee. */
export async function securedChecklistItems(m: EntityManager, app: Application) {
  if (!app.product.secured) return [];
  const c = await m.findOne(Collateral, { where: { applicationId: app.id } });
  return [
    { item: 'Collateral appraised', ok: !!c?.appraisedValueCentavos, detail: c?.appraisalReference ?? 'no appraisal' },
    { item: 'Lien registered on the title', ok: !!c?.lienRegistered, detail: c?.lienReference ?? 'not registered' },
    { item: 'Property insurance in place', ok: !!c?.insured, detail: c?.insurancePolicy ?? 'not insured' },
    { item: 'Developer payee named', ok: !!c?.developerAccount, detail: c ? `${c.developerName} (${c.developerAccount})` : 'none' },
  ];
}

/** A secured loan pays the developer named on the collateral record (third-party payout), not the borrower. */
export async function securedPayoutAccount(m: EntityManager, app: Application): Promise<string | null> {
  if (!app.product.secured) return null;
  return (await m.findOneOrFail(Collateral, { where: { applicationId: app.id } })).developerAccount;
}

/** Reconciliation for secured loans: the payout went to the developer account. */
export async function securedReconcileChecks(m: EntityManager, app: Application, disbursement: Disbursement | undefined) {
  if (!app.product.secured || !disbursement) return [];
  const c = await m.findOne(Collateral, { where: { applicationId: app.id } });
  return [{ check: 'Payout went to the developer named on the offer', ok: !!c && disbursement.destination === c.developerAccount, detail: `${disbursement.destination} vs ${c?.developerAccount ?? 'none'}` }];
}

/** LTV in basis points (rounded up), for display. */
export function ltvBps(amountCentavos: string, appraisedValueCentavos: string | null): number | null {
  if (!appraisedValueCentavos || BigInt(appraisedValueCentavos) <= 0n) return null;
  return new Decimal(amountCentavos).div(appraisedValueCentavos).mul(10000).toDecimalPlaces(0, Decimal.ROUND_UP).toNumber();
}
