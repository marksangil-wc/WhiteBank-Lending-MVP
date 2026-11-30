import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.guard';
import { IntakeService } from './intake.service';
import { MAX_CSV_CHARS } from './parse';

type Req = { user: AuthUser };

export class UploadBatchDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @IsNotEmpty({ message: 'filename is required' }) @MaxLength(200)
  @Matches(/\.csv$/i, { message: 'only .csv files are accepted' }) filename!: string;
  @IsString() @IsNotEmpty({ message: 'the file is empty' })
  @MaxLength(MAX_CSV_CHARS, { message: `the file is larger than ${MAX_CSV_CHARS / 1024} KB` }) csv!: string;
}

/** PRD F4: email or file intake. Both front-line roles share the intake desk, so both see every batch. */
@Controller('intake/batches')
export class IntakeController {
  constructor(private readonly svc: IntakeService) {}

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Post()
  upload(@Body() dto: UploadBatchDto, @Req() r: Req) { return this.svc.upload(dto.filename, dto.csv, r.user); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Get()
  list() { return this.svc.list(); }

  @Roles('LOAN_OFFICER', 'BRANCH_OFFICER') @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) { return this.svc.get(id); }
}
