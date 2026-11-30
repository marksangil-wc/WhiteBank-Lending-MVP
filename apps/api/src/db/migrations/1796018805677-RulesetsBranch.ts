import { MigrationInterface, QueryRunner } from "typeorm";

export class RulesetsBranch1796018805677 implements MigrationInterface {
    name = 'RulesetsBranch1796018805677'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "document_extractions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "documentType" character varying NOT NULL, "extraction" jsonb NOT NULL, "mismatch" boolean NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "capturedById" uuid, CONSTRAINT "PK_87c9ff3b7d04df3c08b361b23c1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_b1487ded771e3e5afa33cef53a" ON "document_extractions" ("applicationId") `);
        await queryRunner.query(`CREATE TABLE "rulesets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "version" character varying NOT NULL, "params" jsonb NOT NULL, "status" character varying NOT NULL, "notes" text NOT NULL DEFAULT '', "testReport" jsonb, "approvedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "createdById" uuid, "approvedById" uuid, CONSTRAINT "UQ_57055a51cee8de681a920d4de65" UNIQUE ("version"), CONSTRAINT "PK_7f1d2230e0c15bdab599eb053d1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_27022dae73e6a85a05194bee27" ON "rulesets" ("status") `);
        await queryRunner.query(`CREATE TABLE "config_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "action" character varying NOT NULL, "actorLabel" character varying NOT NULL, "actorId" uuid, "payload" jsonb NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_ad4724daa3878f3e90c093ad30f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "loan_products" ADD "automationPaused" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "applications" ADD "channel" character varying NOT NULL DEFAULT 'STAFF'`);
        await queryRunner.query(`ALTER TABLE "applications" ADD "rulesetVersion" character varying NOT NULL DEFAULT 'ruleset-v1'`);
        await queryRunner.query(`ALTER TABLE "applications" ADD "verifiedIncomeCentavos" bigint`);
        await queryRunner.query(`ALTER TABLE "decision_records" ADD "shadow" jsonb`);
        await queryRunner.query(`ALTER TABLE "document_extractions" ADD CONSTRAINT "FK_56bfa1378b90aa6b30e6e362677" FOREIGN KEY ("capturedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "rulesets" ADD CONSTRAINT "FK_71f0d4fd5af5f7787465b024dd2" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "rulesets" ADD CONSTRAINT "FK_7b0ab55d75085e76fbc71b33228" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "rulesets" DROP CONSTRAINT "FK_7b0ab55d75085e76fbc71b33228"`);
        await queryRunner.query(`ALTER TABLE "rulesets" DROP CONSTRAINT "FK_71f0d4fd5af5f7787465b024dd2"`);
        await queryRunner.query(`ALTER TABLE "document_extractions" DROP CONSTRAINT "FK_56bfa1378b90aa6b30e6e362677"`);
        await queryRunner.query(`ALTER TABLE "decision_records" DROP COLUMN "shadow"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP COLUMN "verifiedIncomeCentavos"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP COLUMN "rulesetVersion"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP COLUMN "channel"`);
        await queryRunner.query(`ALTER TABLE "loan_products" DROP COLUMN "automationPaused"`);
        await queryRunner.query(`DROP TABLE "config_events"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_27022dae73e6a85a05194bee27"`);
        await queryRunner.query(`DROP TABLE "rulesets"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b1487ded771e3e5afa33cef53a"`);
        await queryRunner.query(`DROP TABLE "document_extractions"`);
    }

}
