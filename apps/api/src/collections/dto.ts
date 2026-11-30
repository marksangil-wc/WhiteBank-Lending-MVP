import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const CENTAVOS = /^[1-9]\d{0,14}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const CALL_OUTCOMES = ['REACHED', 'NO_ANSWER', 'WRONG_NUMBER', 'REFUSED_TO_PAY'] as const;

export class ActionDto {
  @IsIn(['CALL', 'PROMISE_TO_PAY', 'NOTE']) type!: 'CALL' | 'PROMISE_TO_PAY' | 'NOTE';
  @ValidateIf((o) => o.type === 'CALL') @IsIn(CALL_OUTCOMES) outcome?: (typeof CALL_OUTCOMES)[number];
  @ValidateIf((o) => o.type === 'PROMISE_TO_PAY')
  @Matches(CENTAVOS, { message: 'amountCentavos must be a positive whole number of centavos' }) amountCentavos?: string;
  @ValidateIf((o) => o.type === 'PROMISE_TO_PAY') @Matches(DATE, { message: 'promiseDate must be YYYY-MM-DD' }) promiseDate?: string;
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
  @Matches(DATE, { message: 'receivedOn must be YYYY-MM-DD' }) receivedOn!: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class AsOfDto {
  @Matches(DATE, { message: 'asOf must be YYYY-MM-DD' }) asOf!: string;
}

export class DemoPaymentDto {
  @Matches(CENTAVOS, { message: 'amountCentavos must be a positive whole number of centavos' }) amountCentavos!: string;
}

export class DemoMissedDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsInt({ each: true }) @Min(1, { each: true }) seqs!: number[];
}
