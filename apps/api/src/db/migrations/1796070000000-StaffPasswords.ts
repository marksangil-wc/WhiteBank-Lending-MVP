import { MigrationInterface, QueryRunner } from "typeorm";

/** Staff password sign-in (hashed) and the demo superadmin who opens the role picker. */
export class StaffPasswords1796070000000 implements MigrationInterface {
    name = 'StaffPasswords1796070000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "users" ADD "passwordHash" character varying`);
        await queryRunner.query(`CREATE TABLE "super_admins" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "username" character varying NOT NULL, "passwordHash" character varying NOT NULL, CONSTRAINT "UQ_super_admins_username" UNIQUE ("username"), CONSTRAINT "PK_super_admins_id" PRIMARY KEY ("id"))`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "super_admins"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "passwordHash"`);
    }
}
