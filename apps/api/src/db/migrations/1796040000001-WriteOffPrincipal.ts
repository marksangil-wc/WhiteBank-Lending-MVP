import { MigrationInterface, QueryRunner } from "typeorm";

export class WriteOffPrincipal1796040000001 implements MigrationInterface {
    name = 'WriteOffPrincipal1796040000001'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "write_offs" ADD "principalCentavos" bigint`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "write_offs" DROP COLUMN "principalCentavos"`);
    }

}
