import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from 'src/auth/entities/user.entity';

export const TRACKING_FILE_TYPES = ['diet', 'inbody', 'routine'] as const;
export type TrackingFileType = (typeof TRACKING_FILE_TYPES)[number];

export interface TrackingFile {
  // clave del objeto en R2; se usa para borrarlo y no se expone al cliente
  key: string;
  url: string;
  fileName: string;
}

export type TrackingFiles = Record<TrackingFileType, TrackingFile | null>;

export interface TrackingPhoto {
  id: string;
  // clave del objeto en R2; se usa para borrarlo y no se expone al cliente
  key: string;
  url: string;
}

export const INBODY_LEVELS = ['low', 'normal', 'high'] as const;
export type InbodyLevel = (typeof INBODY_LEVELS)[number];

// una zona del cuerpo; null es un dato que el usuario no escribió
export interface InbodySegment {
  kg: number | null;
  percent: number | null;
  level: InbodyLevel | null;
}

export interface InbodySegments {
  leftArm: InbodySegment;
  rightArm: InbodySegment;
  trunk: InbodySegment;
  leftLeg: InbodySegment;
  rightLeg: InbodySegment;
}

// los valores de la hoja del InBody, escritos a mano por el usuario
export interface InbodyValues {
  weight: number | null;
  muscleMass: number | null;
  bodyFatPercentage: number | null;
  lean: InbodySegments;
  fat: InbodySegments;
}

@Entity({ name: 'tracking_records' })
export class TrackingRecord {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // solo fecha (YYYY-MM-DD): con timestamp cambiaría de día según la zona horaria
  @Column({ type: 'date' })
  date!: string;

  @Column({ type: 'text', nullable: true })
  comments!: string | null;

  @Column({ type: 'jsonb' })
  files!: TrackingFiles;

  // en el orden en que se guardaron
  @Column({ type: 'jsonb', default: [] })
  photos!: TrackingPhoto[];

  @Column({ type: 'jsonb', nullable: true })
  inbodyValues!: InbodyValues | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  user!: User;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
