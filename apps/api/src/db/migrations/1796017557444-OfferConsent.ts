import { MigrationInterface, QueryRunner } from "typeorm";

export class OfferConsent1796017557444 implements MigrationInterface {
    name = 'OfferConsent1796017557444'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "offers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicationId" character varying NOT NULL, "principalCentavos" bigint NOT NULL, "tenorMonths" integer NOT NULL, "annualRateBps" integer NOT NULL, "instalmentCentavos" bigint NOT NULL, "totalInterestCentavos" bigint NOT NULL, "totalRepayableCentavos" bigint NOT NULL, "effectiveAnnualRateBps" integer NOT NULL, "disclosureVersion" character varying NOT NULL, "documentHash" character varying NOT NULL, "envelopeId" character varying NOT NULL, "signedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "sentById" uuid, CONSTRAINT "UQ_6d911e68442dac48e56f96a93a3" UNIQUE ("applicationId"), CONSTRAINT "PK_4c88e956195bba85977da21b8f4" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "sim_esign_envelopes" ("idempotencyKey" character varying NOT NULL, "applicationId" character varying NOT NULL, "envelopeId" character varying NOT NULL, "documentHash" character varying NOT NULL, "signedAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "UQ_5633dcb965bdd01d1f7b62ffb19" UNIQUE ("applicationId"), CONSTRAINT "PK_b6b8a42c2e073d2b150d767fee2" PRIMARY KEY ("idempotencyKey"))`);
        await queryRunner.query(`ALTER TABLE "applications" ADD "consentVersion" character varying`);
        await queryRunner.query(`ALTER TABLE "applications" ADD "consentGivenAt" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "offers" ADD CONSTRAINT "FK_5e2f99c19e6e582e48899c9fdd4" FOREIGN KEY ("sentById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "offers" DROP CONSTRAINT "FK_5e2f99c19e6e582e48899c9fdd4"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP COLUMN "consentGivenAt"`);
        await queryRunner.query(`ALTER TABLE "applications" DROP COLUMN "consentVersion"`);
        await queryRunner.query(`DROP TABLE "sim_esign_envelopes"`);
        await queryRunner.query(`DROP TABLE "offers"`);
    }

}
