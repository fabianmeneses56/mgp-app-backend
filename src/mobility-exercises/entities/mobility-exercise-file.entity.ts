import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from 'src/auth/entities/user.entity';

@Entity({ name: 'mobility_exercise_files' })
export class MobilityExerciseFile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // clave del objeto en R2; se usa para borrarlo
  @Column('text', { unique: true })
  key!: string;

  @Column('text')
  url!: string;

  @Column('text')
  mimeType!: string;

  @Column('integer')
  sizeBytes!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  user!: User;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
