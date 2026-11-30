import { MigrationInterface, QueryRunner } from "typeorm";

/** Customer app eKYC: one row per identity verification session (outcome only, no images). */
export class IdentityChecks1796060000000 implements MigrationInterface {
    name = 'IdentityChecks1796060000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "identity_checks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "customerAccountId" character varying NOT NULL, "applicantId" character varying NOT NULL, "provider" character varying NOT NULL, "bizToken" character varying NOT NULL, "status" character varying NOT NULL, "errorCode" integer, "errorMessage" character varying, "similarity" real, "documentPassed" boolean, "attempts" integer NOT NULL DEFAULT 0, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "completedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_identity_checks_bizToken" UNIQUE ("bizToken"), CONSTRAINT "PK_identity_checks_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_identity_checks_customerAccountId" ON "identity_checks" ("customerAccountId")`);
        await queryRunner.query(`CREATE INDEX "IDX_identity_checks_applicantId" ON "identity_checks" ("applicantId")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "IDX_identity_checks_applicantId"`);
        await queryRunner.query(`DROP INDEX "IDX_identity_checks_customerAccountId"`);
        await queryRunner.query(`DROP TABLE "identity_checks"`);
    }
}
