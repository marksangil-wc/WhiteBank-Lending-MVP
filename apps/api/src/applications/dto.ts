import { Transform } from 'class-transformer';
import { Equals, IsInt, IsNotEmpty, IsString, IsUUID, Matches, MaxLength, Min } from 'class-validator';

export class CreateApplicationDto {
  @IsUUID() applicantId!: string;
  @IsUUID() productId!: string;
  /** Integer centavos as a string, e.g. "15000000" for ₱150,000.00 */
  @Matches(/^[1-9]\d{0,14}$/, { message: 'amountCentavos must be a positive whole number of centavos' }) amountCentavos!: string;
  @IsInt() @Min(1) tenorMonths!: number;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @IsNotEmpty({ message: 'purpose is required' }) @MaxLength(200) purpose!: string;
  /** The borrower agreed to the credit, sanctions and data-processing checks (PRD INT-006, CMP-001). */
  @Equals(true, { message: 'borrower consent is required before any checks run' }) consent!: boolean;
}
