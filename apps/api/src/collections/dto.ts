import { registerDecorator, ValidationOptions } from 'class-validator';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const CENTAVOS = /^[1-9]\d{0,14}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** YYYY-MM-DD that is a real calendar date (rejects 2026-02-31). */
export function isCalendarDate(v: unknown): boolean {
  if (typeof v !== 'string' || !DATE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function IsCalendarDate(opts?: ValidationOptions) {
  return (obj: object, prop: string) => registerDecorator({ target: obj.constructor, propertyName: prop, options: opts, validator: { validate: isCalendarDate } });
}

export const CALL_OUTCOMES = ['REACHED', 'NO_ANSWER', 'WRONG_NUMBER', 'REFUSED_TO_PAY'] as const;

export class ActionDto {
  @IsIn(['CALL', 'PROMISE_TO_PAY', 'NOTE']) type!: 'CALL' | 'PROMISE_TO_PAY' | 'NOTE';
  @ValidateIf((o) => o.type === 'CALL') @IsIn(CALL_OUTCOMES) outcome?: (typeof CALL_OUTCOMES)[number];
  @ValidateIf((o) => o.type === 'PROMISE_TO_PAY')
  @Matches(CENTAVOS, { message: 'amountCentavos must be a positive whole number of centavos' }) amountCentavos?: string;
  @ValidateIf((o) => o.type === 'PROMISE_TO_PAY') @IsCalendarDate({ message: 'promiseDate must be a real date (YYYY-MM-DD)' }) promiseDate?: string;
  @ValidateIf((o) => o.type === 'NOTE') @IsString() @MinLength(3) @MaxLength(1000) note?: string;
}

export class ProposeRestructureDto {
  @IsInt() @Min(3) @Max(60) tenorMonths!: number;
  @IsOptional() @IsInt() @Min(0) annualRateBps?: number;
  @IsString() @MinLength(3) @MaxLength(1000) reason!: string;
}

export class DecisionNoteDto {
  @IsString() @MinLength(3) @MaxLength(1000) note!: string;
}

export class RecommendWriteOffDto {
  @IsString() @MinLength(3) @MaxLength(1000) reason!: string;
}

export class RecoveryDto {
  @Matches(CENTAVOS, { message: 'amountCentavos must be a positive whole number of centavos' }) amountCentavos!: string;
  @IsCalendarDate({ message: 'receivedOn must be a real date (YYYY-MM-DD)' }) receivedOn!: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class AsOfDto {
  @IsCalendarDate({ message: 'asOf must be a real date (YYYY-MM-DD)' }) asOf!: string;
}

export class DemoPaymentDto {
  @Matches(CENTAVOS, { message: 'amountCentavos must be a positive whole number of centavos' }) amountCentavos!: string;
}

export class DemoMissedDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsInt({ each: true }) @Min(1, { each: true }) seqs!: number[];
}
