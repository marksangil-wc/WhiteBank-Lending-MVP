import { Type } from 'class-transformer';
import { Equals, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

/** Simulated credit-bureau profiles a demo customer may pick (synthetic data only). */
export const DEMO_PROFILES = ['prime', 'thin-file', 'high-dti', 'income-mismatch', 'sanctions-hit'] as const;
export type DemoProfile = (typeof DEMO_PROFILES)[number];

const CENTAVOS = /^[1-9]\d{0,13}$/;

export class RegisterDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(8, 72) password!: string;
  @IsString() @MinLength(2) @MaxLength(120) fullName!: string;
  @IsDateString({ strict: true }) dateOfBirth!: string;
  @Matches(CENTAVOS, { message: 'monthlyIncomeCentavos must be a positive whole number of centavos' }) monthlyIncomeCentavos!: string;
  @IsString() @MinLength(2) @MaxLength(120) employer!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(600) employmentMonths!: number;
  /** Demo only: which simulated bureau profile this customer gets. Ignored when DEMO_MODE=false. */
  @IsOptional() @IsIn(DEMO_PROFILES) demoProfile?: DemoProfile;
}

export class SignInDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MaxLength(72) password!: string;
}

export class CustomerApplicationDto {
  @IsUUID() productId!: string;
  @Matches(CENTAVOS, { message: 'amountCentavos must be a positive whole number of centavos' }) amountCentavos!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(600) tenorMonths!: number;
  @IsString() @MinLength(2) @MaxLength(200) purpose!: string;
  @Equals(true, { message: 'Consent to the credit, sanctions and identity checks is required' }) consent!: boolean;
}
