import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTrackingRecordInbodyValues1798210800000
  implements MigrationInterface
{
  name = 'AddTrackingRecordInbodyValues1798210800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tracking_records" ADD "inbodyValues" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tracking_records" DROP COLUMN "inbodyValues"`,
    );
  }
}
