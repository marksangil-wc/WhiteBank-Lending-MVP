import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const trim = Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class RegisterCollateralDto {
  @IsIn(['CONDO_UNIT']) type!: 'CONDO_UNIT';
  @trim @IsString() @IsNotEmpty({ message: 'titleNumber is required' }) @MaxLength(60) titleNumber!: string;
  @trim @IsString() @IsNotEmpty({ message: 'address is required' }) @MaxLength(300) address!: string;
  @trim @IsString() @IsNotEmpty({ message: 'developerName is required' }) @MaxLength(120) developerName!: string;
  @trim @Matches(/^SIM-DEV-[A-Z0-9-]{3,40}$/, { message: 'developerAccount must be a simulated developer account (SIM-DEV-…)' }) developerAccount!: string;
}

export class RegistryReferenceDto {
  @trim @IsString() @IsNotEmpty({ message: 'reference is required' }) @MaxLength(60) reference!: string;
}

export class CommitteeVoteDto {
  @IsIn(['APPROVE', 'DECLINE']) vote!: 'APPROVE' | 'DECLINE';
  @IsOptional() @trim @IsString() @MaxLength(1000) conditions?: string;
}
