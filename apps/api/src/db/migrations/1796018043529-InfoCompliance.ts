import { MigrationInterface, QueryRunner } from "typeorm";

export class InfoCompliance1796018043529 implements MigrationInterface {
    name = 'InfoCompliance1796018043529'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "information_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "item" character varying NOT NULL, "months" integer NOT NULL, "status" character varying NOT NULL, "analysis" jsonb, "requestedAt" TIMESTAMP NOT NULL DEFAULT now(), "receivedAt" TIMESTAMP WITH TIME ZONE, "requestedById" uuid, CONSTRAINT "PK_6c42fdd3cb4a12dfa4f4107e2e2" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_23134bad79ffbba93339f32d1d" ON "information_requests" ("applicationId") `);
        await queryRunner.query(`CREATE TABLE "compliance_escalations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "reasonCodes" jsonb NOT NULL, "watchlist" jsonb NOT NULL, "status" character varying NOT NULL, "reviewNote" text, "reviewedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "reviewedById" uuid, CONSTRAINT "UQ_14edffc7b748e3e3fe01d154161" UNIQUE ("applicationId"), CONSTRAINT "PK_e5669072207eabc27f13726f8ed" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "applications" ADD "referredAt" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "information_requests" ADD CONSTRAINT "FK_af7b48b487e0e383b0e58b1bdad" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "compliance_escalations" ADD CONSTRAINT "FK_d085820dd5cf8ca0a88bf7bb4ec" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "compliance_escalations" DROP CONSTRAINT "FK_d085820dd5cf8ca0a88bf7bb4ec"`);
        await queryRunner.query(`ALTER TABLE "information_requests" DROP CONSTRAINT "FK_af7b48b487e0e383b0e58b1bdad"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP COLUMN "referredAt"`);
        await queryRunner.query(`DROP TABLE "compliance_escalations"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_23134bad79ffbba93339f32d1d"`);
        await queryRunner.query(`DROP TABLE "information_requests"`);
    }

}
