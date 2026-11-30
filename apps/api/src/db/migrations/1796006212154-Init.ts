import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1796006212154 implements MigrationInterface {
    name = 'Init1796006212154'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "name" character varying NOT NULL, "role" character varying NOT NULL, "authorityLimitCentavos" bigint, CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "applicants" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "fullName" character varying NOT NULL, "dateOfBirth" date NOT NULL, "monthlyIncomeCentavos" bigint NOT NULL, "employer" character varying NOT NULL, "employmentMonths" integer NOT NULL, "simProfile" character varying NOT NULL, CONSTRAINT "PK_c02ec3c46124479ce758ca50943" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "loan_products" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying NOT NULL, "name" character varying NOT NULL, "minAmountCentavos" bigint NOT NULL, "maxAmountCentavos" bigint NOT NULL, "minTenorMonths" integer NOT NULL, "maxTenorMonths" integer NOT NULL, "annualRateBps" integer NOT NULL, "autoApproveLimitCentavos" bigint NOT NULL, "rulesetVersion" character varying NOT NULL, CONSTRAINT "UQ_0ded6e24f8517fe705a93e84be6" UNIQUE ("code"), CONSTRAINT "PK_3524994d77fb59b9a76e589e7ef" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "applications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "reference" character varying NOT NULL, "amountCentavos" bigint NOT NULL, "tenorMonths" integer NOT NULL, "purpose" character varying NOT NULL, "status" character varying NOT NULL, "version" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "applicantId" uuid, "productId" uuid, "createdById" uuid, CONSTRAINT "UQ_8e384653e7bcce736b99c9feea4" UNIQUE ("reference"), CONSTRAINT "PK_938c0a27255637bde919591888f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_8ee114cee92e995a9e75c05cfb" ON "applications" ("status") `);
        await queryRunner.query(`CREATE TABLE "decision_records" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "rulesetVersion" character varying NOT NULL, "scorecardVersion" character varying NOT NULL, "inputs" jsonb NOT NULL, "ruleResults" jsonb NOT NULL, "score" integer, "grade" character varying, "outcome" character varying NOT NULL, "reasonCodes" jsonb NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "applicationId" uuid, CONSTRAINT "PK_5c4228e4d0688e350f0b43858e9" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "recommendations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "action" character varying NOT NULL, "counterAmountCentavos" bigint, "counterTenorMonths" integer, "overrideReasonCode" character varying, "note" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "applicationId" uuid, "preparedById" uuid, CONSTRAINT "PK_23a8d2db26db8cabb6ae9d6cd87" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "approvals" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "decision" character varying NOT NULL, "approvedAmountCentavos" bigint NOT NULL, "approvedTenorMonths" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "applicationId" uuid, "decidedById" uuid, CONSTRAINT "PK_690417aaefa84d18b1a59e2a499" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "loan_accounts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" uuid NOT NULL, "accountNumber" character varying NOT NULL, "bookingIdempotencyKey" character varying NOT NULL, "principalCentavos" bigint NOT NULL, "totalInterestCentavos" bigint NOT NULL, "annualRateBps" integer NOT NULL, "tenorMonths" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "bookedById" uuid, CONSTRAINT "UQ_6cb58e0253ef7a83168bb7185a2" UNIQUE ("applicationId"), CONSTRAINT "UQ_ef3a46f92b614b1bb6cb5da6573" UNIQUE ("accountNumber"), CONSTRAINT "UQ_8f30725f1c15baaec7f119f305f" UNIQUE ("bookingIdempotencyKey"), CONSTRAINT "REL_6cb58e0253ef7a83168bb7185a" UNIQUE ("applicationId"), CONSTRAINT "PK_1ddb3a7fc4a8e9ed847465f1b5b" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "schedule_lines" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "seq" integer NOT NULL, "dueDate" date NOT NULL, "principalCentavos" bigint NOT NULL, "interestCentavos" bigint NOT NULL, "totalCentavos" bigint NOT NULL, "loanAccountId" uuid, CONSTRAINT "UQ_18d2251c19acadbd5d6d65ae502" UNIQUE ("loanAccountId", "seq"), CONSTRAINT "PK_0af3892e8b89846b78d7a986953" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "disbursements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "loanAccountId" character varying NOT NULL, "idempotencyKey" character varying NOT NULL, "amountCentavos" bigint NOT NULL, "destination" character varying NOT NULL, "reference" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "requestedById" uuid, CONSTRAINT "UQ_242cf643faa71be89a30fd77033" UNIQUE ("loanAccountId"), CONSTRAINT "UQ_002172c4b4f2e6c95b25d57edd2" UNIQUE ("idempotencyKey"), CONSTRAINT "PK_2f9ea0e5b8382113aaa3e51cdfa" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "activity_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "actorId" uuid, "actorLabel" character varying NOT NULL, "action" character varying NOT NULL, "fromStatus" character varying, "toStatus" character varying, "payload" jsonb NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_f8e8d9dbf64f93f58ae52b4a9e4" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a855e395c6325115907ea9a99f" ON "activity_events" ("applicationId") `);
        await queryRunner.query(`ALTER TABLE "applications" ADD CONSTRAINT "FK_909867e55cc94e350ae38383cb5" FOREIGN KEY ("applicantId") REFERENCES "applicants"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "applications" ADD CONSTRAINT "FK_ab600d1d437d40f286ddc865faf" FOREIGN KEY ("productId") REFERENCES "loan_products"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "applications" ADD CONSTRAINT "FK_e0920cba7a5e76659f6f10e884e" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "decision_records" ADD CONSTRAINT "FK_a827c37be83a640744ab21d4c96" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "recommendations" ADD CONSTRAINT "FK_5f68a1b3c362bed9e48ef2ac411" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "recommendations" ADD CONSTRAINT "FK_6609907e9568ff726cc8dc3d32e" FOREIGN KEY ("preparedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "approvals" ADD CONSTRAINT "FK_7cec061b950279430c1f4f6cd00" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "approvals" ADD CONSTRAINT "FK_88e6d43584d92b367d0124ef453" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "loan_accounts" ADD CONSTRAINT "FK_6cb58e0253ef7a83168bb7185a2" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "loan_accounts" ADD CONSTRAINT "FK_14e5f525a91d7341e2a84d29b3a" FOREIGN KEY ("bookedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "schedule_lines" ADD CONSTRAINT "FK_9a96b51bb1c3762c70d01d312d9" FOREIGN KEY ("loanAccountId") REFERENCES "loan_accounts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "disbursements" ADD CONSTRAINT "FK_a9baedaee79ec43369f664ce0ad" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "disbursements" DROP CONSTRAINT "FK_a9baedaee79ec43369f664ce0ad"`);
        await queryRunner.query(`ALTER TABLE "schedule_lines" DROP CONSTRAINT "FK_9a96b51bb1c3762c70d01d312d9"`);
        await queryRunner.query(`ALTER TABLE "loan_accounts" DROP CONSTRAINT "FK_14e5f525a91d7341e2a84d29b3a"`);
        await queryRunner.query(`ALTER TABLE "loan_accounts" DROP CONSTRAINT "FK_6cb58e0253ef7a83168bb7185a2"`);
        await queryRunner.query(`ALTER TABLE "approvals" DROP CONSTRAINT "FK_88e6d43584d92b367d0124ef453"`);
        await queryRunner.query(`ALTER TABLE "approvals" DROP CONSTRAINT "FK_7cec061b950279430c1f4f6cd00"`);
        await queryRunner.query(`ALTER TABLE "recommendations" DROP CONSTRAINT "FK_6609907e9568ff726cc8dc3d32e"`);
        await queryRunner.query(`ALTER TABLE "recommendations" DROP CONSTRAINT "FK_5f68a1b3c362bed9e48ef2ac411"`);
        await queryRunner.query(`ALTER TABLE "decision_records" DROP CONSTRAINT "FK_a827c37be83a640744ab21d4c96"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP CONSTRAINT "FK_e0920cba7a5e76659f6f10e884e"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP CONSTRAINT "FK_ab600d1d437d40f286ddc865faf"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP CONSTRAINT "FK_909867e55cc94e350ae38383cb5"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a855e395c6325115907ea9a99f"`);
        await queryRunner.query(`DROP TABLE "activity_events"`);
        await queryRunner.query(`DROP TABLE "disbursements"`);
        await queryRunner.query(`DROP TABLE "schedule_lines"`);
        await queryRunner.query(`DROP TABLE "loan_accounts"`);
        await queryRunner.query(`DROP TABLE "approvals"`);
        await queryRunner.query(`DROP TABLE "recommendations"`);
        await queryRunner.query(`DROP TABLE "decision_records"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_8ee114cee92e995a9e75c05cfb"`);
        await queryRunner.query(`DROP TABLE "applications"`);
        await queryRunner.query(`DROP TABLE "loan_products"`);
        await queryRunner.query(`DROP TABLE "applicants"`);
        await queryRunner.query(`DROP TABLE "users"`);
    }

}
