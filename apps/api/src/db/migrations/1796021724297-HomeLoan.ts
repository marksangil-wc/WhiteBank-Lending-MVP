import { MigrationInterface, QueryRunner } from "typeorm";

export class HomeLoan1796021724297 implements MigrationInterface {
    name = 'HomeLoan1796021724297'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "collateral" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "type" character varying NOT NULL, "titleNumber" character varying NOT NULL, "address" character varying NOT NULL, "developerName" character varying NOT NULL, "developerAccount" character varying NOT NULL, "appraisedValueCentavos" bigint, "appraisedAt" TIMESTAMP WITH TIME ZONE, "appraisalReference" character varying, "lienRegistered" boolean NOT NULL DEFAULT false, "lienReference" character varying, "insured" boolean NOT NULL DEFAULT false, "insurancePolicy" character varying, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "registeredById" uuid, CONSTRAINT "UQ_09d16d00968bf4e82b8b457a499" UNIQUE ("applicationId"), CONSTRAINT "PK_b116c93b30e3710075aa2af1379" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "committee_reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "quorum" integer NOT NULL, "status" character varying NOT NULL, "amountCentavos" bigint NOT NULL, "tenorMonths" integer NOT NULL, "conditions" text, "minutes" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "decidedAt" TIMESTAMP WITH TIME ZONE, "referredById" uuid, CONSTRAINT "UQ_cf4fa8cc4ad8cfaeae60a2c5c80" UNIQUE ("applicationId"), CONSTRAINT "PK_932aef1ca3fa8d5359d8f0af26e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "committee_votes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "reviewId" character varying NOT NULL, "memberId" uuid NOT NULL, "vote" character varying NOT NULL, "conditions" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_02dba846d803521e65a9f3999a6" UNIQUE ("reviewId", "memberId"), CONSTRAINT "PK_4dd6e3c606d29460b5798637926" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_44c9fd601a83e9cb2f95dc6d02" ON "committee_votes" ("reviewId") `);
        await queryRunner.query(`ALTER TABLE "loan_products" ADD "secured" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "collateral" ADD CONSTRAINT "FK_7694e955e11742bf931d53b4639" FOREIGN KEY ("registeredById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "committee_reviews" ADD CONSTRAINT "FK_afff4a4c87b859afbf79600c03b" FOREIGN KEY ("referredById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "committee_votes" ADD CONSTRAINT "FK_3e5b0c0d5fad9f600ed50bbe774" FOREIGN KEY ("memberId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "committee_votes" DROP CONSTRAINT "FK_3e5b0c0d5fad9f600ed50bbe774"`);
        await queryRunner.query(`ALTER TABLE "committee_reviews" DROP CONSTRAINT "FK_afff4a4c87b859afbf79600c03b"`);
        await queryRunner.query(`ALTER TABLE "collateral" DROP CONSTRAINT "FK_7694e955e11742bf931d53b4639"`);
        await queryRunner.query(`ALTER TABLE "loan_products" DROP COLUMN "secured"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_44c9fd601a83e9cb2f95dc6d02"`);
        await queryRunner.query(`DROP TABLE "committee_votes"`);
        await queryRunner.query(`DROP TABLE "committee_reviews"`);
        await queryRunner.query(`DROP TABLE "collateral"`);
    }

}
