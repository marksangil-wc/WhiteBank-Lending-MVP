import { MigrationInterface, QueryRunner } from "typeorm";

export class Collections1796032526387 implements MigrationInterface {
    name = 'Collections1796032526387'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "sim_servicing_lines" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "accountNumber" character varying NOT NULL, "generation" integer NOT NULL, "seq" integer NOT NULL, "dueDate" date NOT NULL, "principalCentavos" bigint NOT NULL, "interestCentavos" bigint NOT NULL, "totalCentavos" bigint NOT NULL, "paidCentavos" bigint NOT NULL DEFAULT '0', "missed" boolean NOT NULL DEFAULT false, "closed" boolean NOT NULL DEFAULT false, CONSTRAINT "UQ_6867b62ac897293392ea2e8ed38" UNIQUE ("accountNumber", "generation", "seq"), CONSTRAINT "PK_8fe1c2062bc836b1cd2ca413350" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_be74374b13d49853196d774f59" ON "sim_servicing_lines" ("accountNumber") `);
        await queryRunner.query(`CREATE TABLE "sim_servicing_clock" ("id" integer NOT NULL, "asOf" date NOT NULL, CONSTRAINT "PK_222da1e4e4f74f1562c170414fe" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "sim_servicing_restructures" ("idempotencyKey" character varying NOT NULL, "accountNumber" character varying NOT NULL, "result" jsonb NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_04c3e6b1ba594a20ae7f8e66ff6" PRIMARY KEY ("idempotencyKey"))`);
        await queryRunner.query(`CREATE TABLE "sim_reminders" ("idempotencyKey" character varying NOT NULL, "reference" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_636fac0ac0d7d75212271b31e77" PRIMARY KEY ("idempotencyKey"))`);
        await queryRunner.query(`CREATE TABLE "collection_cases" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "loanAccountId" character varying NOT NULL, "applicationId" character varying NOT NULL, "accountNumber" character varying NOT NULL, "borrowerName" character varying NOT NULL, "status" character varying NOT NULL, "dpd" integer NOT NULL, "bucket" character varying, "overdueCentavos" bigint NOT NULL, "outstandingPrincipalCentavos" bigint NOT NULL, "asOf" date NOT NULL, "version" integer NOT NULL, "openedAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_6cc01beb739ea9b483cbb66653e" UNIQUE ("loanAccountId"), CONSTRAINT "PK_94e73928e1dcdba0e1d733381e1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_440575fad43d4332b7d4de616f" ON "collection_cases" ("applicationId") `);
        await queryRunner.query(`CREATE INDEX "IDX_415073ebb938c07572ff995057" ON "collection_cases" ("status") `);
        await queryRunner.query(`CREATE TABLE "collection_actions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "caseId" character varying NOT NULL, "type" character varying NOT NULL, "outcome" character varying, "promiseAmountCentavos" bigint, "promiseDate" date, "note" text, "actorId" uuid NOT NULL, "actorName" character varying NOT NULL, "occurredAt" TIMESTAMP WITH TIME ZONE NOT NULL, "contactDay" date NOT NULL, CONSTRAINT "PK_844aca4239b7cf37d1b56043678" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_fe69a9800b6c51e2dc059c5509" ON "collection_actions" ("caseId") `);
        await queryRunner.query(`CREATE TABLE "reminder_deliveries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "caseId" character varying NOT NULL, "channel" character varying NOT NULL, "template" character varying NOT NULL, "bucket" character varying NOT NULL, "sentOn" date NOT NULL, "status" character varying NOT NULL, "reference" character varying, "error" character varying, "attempts" integer NOT NULL DEFAULT '1', "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_e3a71c5935258453f28a84c880e" UNIQUE ("caseId", "channel", "sentOn"), CONSTRAINT "PK_27a51a312a6045e6390716e6de0" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_89aeaf6a15786d1e356f22ddbb" ON "reminder_deliveries" ("caseId") `);
        await queryRunner.query(`CREATE TABLE "restructure_proposals" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "caseId" character varying NOT NULL, "status" character varying NOT NULL, "principalCentavos" bigint NOT NULL, "tenorMonths" integer NOT NULL, "annualRateBps" integer NOT NULL, "firstDueDate" date NOT NULL, "reason" text NOT NULL, "proposedById" uuid NOT NULL, "proposedByName" character varying NOT NULL, "decidedById" uuid, "decidedByName" character varying, "decisionNote" text, "approvalIdempotencyKey" character varying, "generation" integer, "closedLines" jsonb, "newSchedule" jsonb, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "decidedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_ec88ecb81186ef5d17fea4156a5" UNIQUE ("approvalIdempotencyKey"), CONSTRAINT "PK_ada4d6934a857951f667137ff65" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_ebf6bb12be0b72ee83e9386c83" ON "restructure_proposals" ("caseId") `);
        await queryRunner.query(`CREATE TABLE "write_offs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "caseId" character varying NOT NULL, "status" character varying NOT NULL, "amountCentavos" bigint NOT NULL, "reason" text NOT NULL, "recommendedById" uuid NOT NULL, "recommendedByName" character varying NOT NULL, "decidedById" uuid, "decidedByName" character varying, "decisionNote" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "decidedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_5ea700b624a2713f69dcf5998ae" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_af45eade363a4dcc80aa21e13a" ON "write_offs" ("caseId") `);
        await queryRunner.query(`CREATE TABLE "recoveries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "writeOffId" character varying NOT NULL, "idempotencyKey" character varying NOT NULL, "amountCentavos" bigint NOT NULL, "receivedOn" date NOT NULL, "note" text, "recordedById" uuid NOT NULL, "recordedByName" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_053a3f6951386ac1663f49ac955" UNIQUE ("idempotencyKey"), CONSTRAINT "PK_7f7fdc38ebfdfdaa075d0ae0a1a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_67df5ed29b8d9e97ad3524a08e" ON "recoveries" ("writeOffId") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_67df5ed29b8d9e97ad3524a08e"`);
        await queryRunner.query(`DROP TABLE "recoveries"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_af45eade363a4dcc80aa21e13a"`);
        await queryRunner.query(`DROP TABLE "write_offs"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ebf6bb12be0b72ee83e9386c83"`);
        await queryRunner.query(`DROP TABLE "restructure_proposals"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_89aeaf6a15786d1e356f22ddbb"`);
        await queryRunner.query(`DROP TABLE "reminder_deliveries"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_fe69a9800b6c51e2dc059c5509"`);
        await queryRunner.query(`DROP TABLE "collection_actions"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_415073ebb938c07572ff995057"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_440575fad43d4332b7d4de616f"`);
        await queryRunner.query(`DROP TABLE "collection_cases"`);
        await queryRunner.query(`DROP TABLE "sim_reminders"`);
        await queryRunner.query(`DROP TABLE "sim_servicing_restructures"`);
        await queryRunner.query(`DROP TABLE "sim_servicing_clock"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_be74374b13d49853196d774f59"`);
        await queryRunner.query(`DROP TABLE "sim_servicing_lines"`);
    }

}
