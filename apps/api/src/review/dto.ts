import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateIf } from 'class-validator';
import { OVERRIDE_REASONS } from './review-rules';

export class RecommendDto {
  @IsIn(['APPROVE', 'DECLINE', 'COUNTER_OFFER']) action!: 'APPROVE' | 'DECLINE' | 'COUNTER_OFFER';
  @ValidateIf((o) => o.action === 'COUNTER_OFFER')
  @Matches(/^[1-9]\d{0,14}$/, { message: 'counterAmountCentavos must be a positive whole number of centavos' })
  counterAmountCentavos?: string;
  @ValidateIf((o) => o.action === 'COUNTER_OFFER') @IsInt() @Min(1) counterTenorMonths?: number;
  @IsOptional() @IsIn(Object.keys(OVERRIDE_REASONS)) overrideReasonCode?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class ApproveDto {
  @IsIn(['APPROVE', 'DECLINE']) decision!: 'APPROVE' | 'DECLINE';
  @IsOptional() @IsIn(Object.keys(OVERRIDE_REASONS)) overrideReasonCode?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class EscalateDto {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
