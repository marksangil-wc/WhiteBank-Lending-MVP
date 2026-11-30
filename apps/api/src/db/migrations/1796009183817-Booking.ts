import { MigrationInterface, QueryRunner } from "typeorm";

export class Booking1796009183817 implements MigrationInterface {
    name = 'Booking1796009183817'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "booking_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "principalCentavos" bigint NOT NULL, "tenorMonths" integer NOT NULL, "annualRateBps" integer NOT NULL, "firstDueDate" date NOT NULL, "destinationAccount" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "preparedById" uuid, CONSTRAINT "UQ_adb647fb55915787cf9b80e1089" UNIQUE ("applicationId"), CONSTRAINT "PK_62c29ee249979fe0bcdcde33dae" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "sim_core_loans" ("idempotencyKey" character varying NOT NULL, "applicationId" character varying NOT NULL, "accountNumber" character varying NOT NULL, "result" jsonb NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_beeee4afe7a3953a9f2b8bca928" UNIQUE ("applicationId"), CONSTRAINT "UQ_6519322f62d55c0ea07d03f57ef" UNIQUE ("accountNumber"), CONSTRAINT "PK_9340da2110df1f36378a7e861eb" PRIMARY KEY ("idempotencyKey"))`);
        await queryRunner.query(`CREATE TABLE "sim_disbursements" ("idempotencyKey" character varying NOT NULL, "accountNumber" character varying NOT NULL, "reference" character varying NOT NULL, "amountCentavos" bigint NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_2a6d52080026871cbb239690ca5" UNIQUE ("accountNumber"), CONSTRAINT "PK_4bcae6adb17fcfdc86699fcfe2a" PRIMARY KEY ("idempotencyKey"))`);
        await queryRunner.query(`ALTER TABLE "booking_requests" ADD CONSTRAINT "FK_b71e6156c7b02a4fce945229bd2" FOREIGN KEY ("preparedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "booking_requests" DROP CONSTRAINT "FK_b71e6156c7b02a4fce945229bd2"`);
        await queryRunner.query(`DROP TABLE "sim_disbursements"`);
        await queryRunner.query(`DROP TABLE "sim_core_loans"`);
        await queryRunner.query(`DROP TABLE "booking_requests"`);
    }

}
