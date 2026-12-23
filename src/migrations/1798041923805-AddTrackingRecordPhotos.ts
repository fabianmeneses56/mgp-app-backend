import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTrackingRecordPhotos1798041923805
  implements MigrationInterface
{
  name = 'AddTrackingRecordPhotos1798041923805';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tracking_records" ADD "photos" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tracking_records" DROP COLUMN "photos"`,
    );
  }
}
