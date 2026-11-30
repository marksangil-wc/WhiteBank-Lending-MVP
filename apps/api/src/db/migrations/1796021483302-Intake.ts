import { MigrationInterface, QueryRunner } from "typeorm";

export class Intake1796021483302 implements MigrationInterface {
    name = 'Intake1796021483302'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "intake_batches" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "filename" character varying NOT NULL, "totalRows" integer NOT NULL, "createdCount" integer NOT NULL, "duplicateCount" integer NOT NULL, "invalidCount" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "uploadedById" uuid, CONSTRAINT "PK_fc1bbbd4c97411ffb2484e07250" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "intake_rows" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "rowNumber" integer NOT NULL, "raw" text NOT NULL, "parsed" jsonb, "status" character varying NOT NULL, "errors" jsonb NOT NULL DEFAULT '[]', "applicationId" uuid, "batchId" uuid, CONSTRAINT "PK_46012902aaaa213b2a95aace68a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_c95c2d468c09eb0bce9b7c68e4" ON "intake_rows" ("batchId") `);
        await queryRunner.query(`ALTER TABLE "intake_batches" ADD CONSTRAINT "FK_02e48c0844efeffcb86d8bf4c0b" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "intake_rows" ADD CONSTRAINT "FK_c95c2d468c09eb0bce9b7c68e4e" FOREIGN KEY ("batchId") REFERENCES "intake_batches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "intake_rows" DROP CONSTRAINT "FK_c95c2d468c09eb0bce9b7c68e4e"`);
        await queryRunner.query(`ALTER TABLE "intake_batches" DROP CONSTRAINT "FK_02e48c0844efeffcb86d8bf4c0b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c95c2d468c09eb0bce9b7c68e4"`);
        await queryRunner.query(`DROP TABLE "intake_rows"`);
        await queryRunner.query(`DROP TABLE "intake_batches"`);
    }

}
