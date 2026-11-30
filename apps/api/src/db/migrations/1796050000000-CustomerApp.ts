import { MigrationInterface, QueryRunner } from "typeorm";

/** Customer mobile app: borrower sign-ins. (applications."createdById" is already nullable, so app requests need no change there.) */
export class CustomerApp1796050000000 implements MigrationInterface {
    name = 'CustomerApp1796050000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "customer_accounts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "passwordHash" character varying NOT NULL, "applicantId" uuid NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_customer_accounts_email" UNIQUE ("email"), CONSTRAINT "REL_customer_accounts_applicantId" UNIQUE ("applicantId"), CONSTRAINT "PK_customer_accounts_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "customer_accounts" ADD CONSTRAINT "FK_customer_accounts_applicantId" FOREIGN KEY ("applicantId") REFERENCES "applicants"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "customer_accounts" DROP CONSTRAINT "FK_customer_accounts_applicantId"`);
        await queryRunner.query(`DROP TABLE "customer_accounts"`);
    }
}
