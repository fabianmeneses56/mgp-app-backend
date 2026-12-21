import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMobilityExerciseFiles1797868167723
  implements MigrationInterface
{
  name = 'AddMobilityExerciseFiles1797868167723';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "mobility_exercise_files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "key" text NOT NULL, "url" text NOT NULL, "mimeType" text NOT NULL, "sizeBytes" integer NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "userId" uuid NOT NULL, CONSTRAINT "UQ_ea4f9c90c66730fcd35c660f45d" UNIQUE ("key"), CONSTRAINT "PK_0215f520a3a58d33c07dccc4786" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "mobility_exercise_files" ADD CONSTRAINT "FK_42a091f6ac17ed98d10ce4114aa" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mobility_exercise_files" DROP CONSTRAINT "FK_42a091f6ac17ed98d10ce4114aa"`,
    );
    await queryRunner.query(`DROP TABLE "mobility_exercise_files"`);
  }
}
