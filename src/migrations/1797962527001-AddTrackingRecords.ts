import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTrackingRecords1797962527001 implements MigrationInterface {
  name = 'AddTrackingRecords1797962527001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tracking_records" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "date" date NOT NULL, "comments" text, "files" jsonb NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "userId" uuid NOT NULL, CONSTRAINT "PK_d8e65a6c2be3acafaebf5cf2805" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "tracking_records" ADD CONSTRAINT "FK_b2a459564af0d0d285ef2746585" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tracking_records" DROP CONSTRAINT "FK_b2a459564af0d0d285ef2746585"`,
    );
    await queryRunner.query(`DROP TABLE "tracking_records"`);
  }
}
