import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { User } from 'src/auth/entities/user.entity';
import { CloudflareR2Module } from 'src/cloudflare-r2/cloudflare-r2.module';
import { CloudflareR2Service } from 'src/cloudflare-r2/cloudflare-r2.service';
import {
  InbodyValues,
  TrackingFileType,
  TrackingRecord,
} from './entities/tracking-record.entity';
import { TrackingRecordsModule } from './tracking-records.module';

type Row = Omit<TrackingRecord, 'user'> & { user: { id: string } };
type Where = { id?: string; user: { id: string } };
type Lock = { mode: string };
type Order = Partial<Record<'date' | 'createdAt', 'DESC'>>;
type PublicRecord = {
  id: string;
  date: string;
  comments: string | null;
  files: Record<TrackingFileType, { url: string; fileName: string } | null>;
  photos: { id: string; url: string }[];
  inbodyValues: InbodyValues | null;
};

describe('/api/tracking-records', () => {
  const path = '/api/tracking-records';
  const pdf = Buffer.from('%PDF-1.7\n%%EOF');
  const jpg = Buffer.from('ffd8ffe0', 'hex');
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const webp = Buffer.from('RIFF0000WEBP');
  const uploadFile = jest.fn((key: string) =>
    Promise.resolve(`https://cdn.test/${key}`),
  );
  const deleteFile = jest.fn<Promise<void>, [string]>(() => Promise.resolve());
  let rows: Row[] = [];

  const matches = (row: Row, { id, user }: Where) =>
    row.user.id === user.id && (id === undefined || row.id === id);

  const repository = {
    create: (data: Partial<Row>) => data,
    // como TypeORM: con id conocido solo pisa las propiedades definidas
    save: jest.fn((data: Partial<Row>) => {
      const existing = rows.find((row) => row.id === data.id);
      if (existing) {
        const defined = Object.entries(data).filter(
          ([, value]) => value !== undefined,
        );
        Object.assign(existing, Object.fromEntries(defined));
        return Promise.resolve(data);
      }
      // la fila ya no existe: TypeORM intenta un INSERT y userId es NOT NULL
      if (!data.user) return Promise.reject(new Error('null userId'));
      const row = { ...data, id: randomUUID(), createdAt: new Date() } as Row;
      rows.push(row);
      return Promise.resolve(row);
    }),
    find: ({ where, order }: { where: Where; order: Order }) => {
      const fields = Object.keys(order) as (keyof Order)[];
      const found = rows.filter((row) => matches(row, where));
      found.sort((a, b) => {
        for (const field of fields) {
          if (a[field] > b[field]) return -1;
          if (a[field] < b[field]) return 1;
        }
        return 0;
      });
      return Promise.resolve(found);
    },
    findOne: jest.fn(({ where }: { where: Where; lock?: Lock }) => {
      const row = rows.find((candidate) => matches(candidate, where));
      return Promise.resolve(row ? { ...row } : null);
    }),
    findOneBy: (where: Where) => repository.findOne({ where }),
    remove: (row: Row) => {
      rows = rows.filter(({ id }) => id !== row.id);
      return Promise.resolve(row);
    },
    manager: {
      transaction: <T>(
        run: (manager: { getRepository: () => unknown }) => Promise<T>,
      ) => run({ getRepository: () => repository }),
    },
  };

  let app: INestApplication;
  let token: string;
  let otherToken: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [CloudflareR2Module, TrackingRecordsModule],
    })
      .overrideProvider(ConfigService)
      .useValue({ get: () => 'test-secret' })
      .overrideProvider(getRepositoryToken(User))
      .useValue({
        findOneBy: ({ id }: { id: string }) =>
          Promise.resolve({ id, isActive: true }),
      })
      .overrideProvider(getRepositoryToken(TrackingRecord))
      .useValue(repository)
      .overrideProvider(CloudflareR2Service)
      .useValue({ uploadFile, deleteFile })
      .compile();

    // sin logger: los 500 provocados a propósito ensuciarían la salida
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    // igual que en main.ts
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    token = app.get(JwtService).sign({ id: randomUUID() });
    otherToken = app.get(JwtService).sign({ id: randomUUID() });
  });

  beforeEach(() => {
    rows = [];
    uploadFile.mockClear();
    deleteFile.mockClear();
    repository.save.mockClear();
    repository.findOne.mockClear();
  });

  afterAll(async () => {
    await app.close();
  });

  function send(
    method: 'get' | 'post' | 'patch' | 'delete',
    url = path,
    as = token,
  ) {
    return request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${as}`);
  }

  async function createRecord(
    fields: Record<string, string> = {},
    files: TrackingFileType[] = [],
    as = token,
  ) {
    const req = send('post', path, as).field({ date: '2026-12-22', ...fields });
    for (const type of files) req.attach(type, pdf, `${type}.pdf`);
    const response = await req.expect(201);
    return response.body as PublicRecord;
  }

  async function createWithPhotos(count: number) {
    const req = send('post').field('date', '2026-12-22');
    for (let i = 0; i < count; i++) req.attach('photos', jpg, `${i}.jpg`);
    const response = await req.expect(201);
    return response.body as PublicRecord;
  }

  const photoKeys = () => rows[0].photos.map(({ key }) => key);

  // ejecuta otra petición completa mientras la siguiente subida está en curso
  function duringNextUpload(otherRequest: () => Promise<unknown>) {
    uploadFile.mockImplementationOnce(async (key) => {
      await otherRequest();
      return `https://cdn.test/${key}`;
    });
  }

  const lockedReads = () =>
    repository.findOne.mock.calls.filter(
      ([{ lock }]) => lock?.mode === 'pessimistic_write',
    );

  const keyOf = (id: string, type: TrackingFileType) =>
    rows.find((row) => row.id === id)!.files[type]!.key;

  describe('POST', () => {
    it('creates a record with its three PDFs', async () => {
      const body = await createRecord({ comments: 'Subí 1 kg' }, [
        'diet',
        'inbody',
        'routine',
      ]);

      expect(uploadFile).toHaveBeenCalledTimes(3);
      for (const [key] of uploadFile.mock.calls) {
        expect(key).toMatch(/^tracking-records\/[a-f0-9-]{36}\.pdf$/);
        expect(uploadFile).toHaveBeenCalledWith(
          key,
          pdf,
          'application/pdf',
          'inline',
        );
      }
      const id = rows[0].id;
      const file = (type: TrackingFileType) => ({
        url: `https://cdn.test/${keyOf(id, type)}`,
        fileName: `${type}.pdf`,
      });
      // toEqual exacto: ni key, ni user, ni createdAt
      expect(body).toEqual({
        id,
        date: '2026-12-22',
        comments: 'Subí 1 kg',
        files: {
          diet: file('diet'),
          inbody: file('inbody'),
          routine: file('routine'),
        },
        photos: [],
        inbodyValues: null,
      });
    });

    it('only requires the date', async () => {
      expect(await createRecord()).toEqual({
        id: rows[0].id,
        date: '2026-12-22',
        comments: null,
        files: { diet: null, inbody: null, routine: null },
        photos: [],
        inbodyValues: null,
      });
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('stores empty comments as null', async () => {
      expect((await createRecord({ comments: '' })).comments).toBeNull();
    });

    it('allows several records in the same month', async () => {
      await createRecord({ date: '2026-12-01' });
      await createRecord({ date: '2026-12-01' });
      expect(rows).toHaveLength(2);
    });

    it('keeps accents in the original file name', async () => {
      const response = await send('post')
        .field('date', '2026-12-22')
        .attach('diet', pdf, 'dieta-año.pdf')
        .expect(201);
      expect((response.body as PublicRecord).files.diet?.fileName).toBe(
        'dieta-año.pdf',
      );
    });

    it.each([
      '',
      '22-12-2026',
      '2026-02-30',
      '2026-12',
      '2026-12-22T10:00:00Z',
    ])('rejects the date "%s"', async (date) => {
      await send('post')
        .field('date', date)
        .attach('diet', pdf, 'a.pdf')
        .expect(400);
      expect(uploadFile).not.toHaveBeenCalled();
    });

    it('rejects a missing date and unknown fields', async () => {
      await send('post').field('comments', 'x').expect(400);
      await send('post').field({ date: '2026-12-22', other: 'x' }).expect(400);
      await send('post')
        .field('date', '2026-12-22')
        .attach('other', pdf, 'a.pdf')
        .expect(400);
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', pdf, 'a.pdf')
        .attach('diet', pdf, 'b.pdf')
        .expect(400);
      expect(rows).toEqual([]);
    });

    it.each([
      ['a different type', Buffer.from('text'), 'a.txt'],
      ['a mislabeled file', Buffer.from('text'), 'a.pdf'],
      ['a PDF sent as an image', pdf, 'a.png'],
      ['an empty file', Buffer.alloc(0), 'a.pdf'],
    ])('uploads nothing when one file is %s', async (_name, data, fileName) => {
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', pdf, 'ok.pdf')
        .attach('inbody', data, fileName)
        .expect(400);
      expect(uploadFile).not.toHaveBeenCalled();
      expect(rows).toEqual([]);
    });

    it('allows 5 MiB per PDF and rejects larger ones', async () => {
      const data = Buffer.alloc(5 * 1024 * 1024 + 1);
      pdf.copy(data);
      const max = data.subarray(0, -1);
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', max, 'a.pdf')
        .attach('inbody', max, 'b.pdf')
        .attach('routine', max, 'c.pdf')
        .expect(201);
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', data, 'a.pdf')
        .expect(413);
      expect(rows).toHaveLength(1);
    });

    it.each([
      [
        'too many text fields',
        { a: 'x', b: 'x', c: 'x', d: 'x', e: 'x' },
        'Too many fields',
      ],
      [
        'an oversized text field',
        { comments: 'x'.repeat(100 * 1024 + 1) },
        'Field value too long - comments',
      ],
    ])('rejects %s before buffering it', async (_name, fields, message) => {
      const response = await send('post')
        .field({ date: '2026-12-22', ...fields })
        .expect(400);
      expect((response.body as { message: string }).message).toBe(message);
      expect(rows).toEqual([]);
    });

    it('deletes every uploaded PDF when one upload fails', async () => {
      uploadFile.mockRejectedValueOnce(new Error('r2 down'));
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', pdf, 'a.pdf')
        .attach('inbody', pdf, 'b.pdf')
        .expect(500);
      const [, [uploadedKey]] = uploadFile.mock.calls;
      expect(deleteFile).toHaveBeenCalledWith(uploadedKey);
      expect(rows).toEqual([]);
    });

    it('deletes the uploaded PDFs when saving fails', async () => {
      repository.save.mockRejectedValueOnce(new Error('db down'));
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', pdf, 'a.pdf')
        .expect(500);
      expect(deleteFile).toHaveBeenCalledWith(uploadFile.mock.calls[0][0]);
    });
  });

  describe('photos', () => {
    it('stores every photo in the order it was sent', async () => {
      // la primera termina de subir de última
      uploadFile.mockImplementationOnce(async (key) => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return `https://cdn.test/${key}`;
      });
      const response = await send('post')
        .field('date', '2026-12-22')
        .attach('photos', jpg, 'a.jpg')
        .attach('photos', png, 'b.png')
        .attach('photos', webp, 'c.webp')
        .expect(201);

      const keys = photoKeys();
      expect(keys.map((key) => key.split('.')[1])).toEqual([
        'jpg',
        'png',
        'webp',
      ]);
      expect(uploadFile.mock.calls).toEqual([
        [keys[0], jpg, 'image/jpeg', 'inline'],
        [keys[1], png, 'image/png', 'inline'],
        [keys[2], webp, 'image/webp', 'inline'],
      ]);
      // toEqual exacto: la clave de R2 no sale de la API
      expect((response.body as PublicRecord).photos).toEqual(
        rows[0].photos.map(({ id, key }) => ({
          id,
          url: `https://cdn.test/${key}`,
        })),
      );
      const stored = await send('get', `${path}/${rows[0].id}`).expect(200);
      expect(stored.body).toEqual(response.body);
    });

    it.each([
      ['a PDF', pdf, 'a.pdf'],
      ['a mislabeled file', Buffer.from('text'), 'a.jpg'],
      ['a PNG sent as JPEG', png, 'a.jpg'],
      ['an unsupported image', Buffer.from('GIF89a'), 'a.gif'],
      ['an empty file', Buffer.alloc(0), 'a.jpg'],
    ])('uploads nothing when one photo is %s', async (_name, data, name) => {
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', pdf, 'ok.pdf')
        .attach('photos', jpg, 'ok.jpg')
        .attach('photos', data, name)
        .expect(400);
      expect(uploadFile).not.toHaveBeenCalled();
      expect(rows).toEqual([]);
    });

    it('allows 10 photos plus the three PDFs, and no more', async () => {
      const full = (photos: number) => {
        const req = send('post').field('date', '2026-12-22');
        for (const type of ['diet', 'inbody', 'routine'])
          req.attach(type, pdf, `${type}.pdf`);
        for (let i = 0; i < photos; i++) req.attach('photos', jpg, `${i}.jpg`);
        return req;
      };
      await full(10).expect(201);
      await full(11).expect(400);
      expect(rows).toHaveLength(1);
    });

    it('rejects photos over 5 MiB', async () => {
      const data = Buffer.alloc(5 * 1024 * 1024 + 1);
      jpg.copy(data);
      await send('post')
        .field('date', '2026-12-22')
        .attach('photos', data, 'a.jpg')
        .expect(413);
    });

    it('deletes PDFs and photos already uploaded when one fails', async () => {
      uploadFile.mockResolvedValueOnce('https://cdn.test/diet');
      uploadFile.mockRejectedValueOnce(new Error('r2 down'));
      await send('post')
        .field('date', '2026-12-22')
        .attach('diet', pdf, 'a.pdf')
        .attach('photos', jpg, 'a.jpg')
        .attach('photos', jpg, 'b.jpg')
        .expect(500);
      const [[diet], , [second]] = uploadFile.mock.calls;
      expect(deleteFile.mock.calls.flat().sort()).toEqual(
        [diet, second].sort(),
      );
      expect(rows).toEqual([]);
    });

    it('adds new photos at the end and keeps the rest', async () => {
      const record = await createWithPhotos(2);
      const response = await send('patch', `${path}/${record.id}`)
        .attach('photos', png, 'c.png')
        .expect(200);
      const { photos } = response.body as PublicRecord;
      expect(photos).toHaveLength(3);
      expect(photos.slice(0, 2)).toEqual(record.photos);
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('removes the listed photos while adding others', async () => {
      const record = await createWithPhotos(3);
      const keys = photoKeys();
      const [first, middle, last] = record.photos;
      const response = await send('patch', `${path}/${record.id}`)
        .field('removePhotos', `${first.id}, ${last.id}`)
        .attach('photos', png, 'd.png')
        .expect(200);
      const { photos } = response.body as PublicRecord;
      expect(photos).toHaveLength(2);
      expect(photos[0]).toEqual(middle);
      expect(photos[1].url).toMatch(/\.png$/);
      expect(deleteFile.mock.calls.flat()).toEqual([keys[0], keys[2]]);
    });

    it('ignores an empty removePhotos and photos it does not have', async () => {
      const record = await createWithPhotos(1);
      for (const value of ['', randomUUID()]) {
        const response = await send('patch', `${path}/${record.id}`)
          .field('removePhotos', value)
          .expect(200);
        expect(response.body).toEqual(record);
      }
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('rejects invalid ids, and removePhotos when creating', async () => {
      const { id } = await createWithPhotos(1);
      await send('patch', `${path}/${id}`)
        .field('removePhotos', 'nope')
        .expect(400);
      await send('post')
        .field({ date: '2026-12-22', removePhotos: randomUUID() })
        .expect(400);
      expect(rows).toHaveLength(1);
      expect(rows[0].photos).toHaveLength(1);
    });

    it('accepts every text field in the same edit', async () => {
      const { id, photos } = await createWithPhotos(1);
      await send('patch', `${path}/${id}`)
        .field({
          date: '2026-12-23',
          comments: 'x',
          removeFiles: 'diet',
          removePhotos: photos[0].id,
        })
        .expect(200);
      expect(rows[0].photos).toEqual([]);
    });

    it('keeps photos that another edit saved during the upload', async () => {
      const { id } = await createWithPhotos(1);
      duringNextUpload(() =>
        send('patch', `${path}/${id}`)
          .attach('photos', png, 'b.png')
          .expect(200),
      );
      await send('patch', `${path}/${id}`)
        .attach('photos', webp, 'c.webp')
        .expect(200);
      expect(photoKeys().map((key) => key.split('.')[1])).toEqual([
        'jpg',
        'png',
        'webp',
      ]);
    });

    it('keeps the photos and discards the new ones when saving fails', async () => {
      const record = await createWithPhotos(1);
      repository.save.mockRejectedValueOnce(new Error('db down'));
      await send('patch', `${path}/${record.id}`)
        .field('removePhotos', record.photos[0].id)
        .attach('photos', png, 'b.png')
        .expect(500);
      expect(deleteFile.mock.calls).toEqual([[uploadFile.mock.calls[1][0]]]);
      const stored = await send('get', `${path}/${record.id}`).expect(200);
      expect(stored.body).toEqual(record);
    });

    it('deletes the photos along with the record', async () => {
      const { id } = await createWithPhotos(2);
      const keys = photoKeys();
      await send('delete', `${path}/${id}`).expect(204);
      expect(deleteFile.mock.calls.flat()).toEqual(keys);
    });
  });

  describe('inbodyValues', () => {
    const segment = { kg: 3.48, percent: 108.4, level: 'normal' as const };
    const emptySegment = { kg: null, percent: null, level: null };
    const values: InbodyValues = {
      weight: 78.5,
      muscleMass: 32.7,
      bodyFatPercentage: 26,
      lean: {
        leftArm: segment,
        rightArm: { kg: 3.62, percent: 112.5, level: 'normal' },
        trunk: { kg: 27.3, percent: 106.7, level: 'normal' },
        leftLeg: { kg: 8.29, percent: 92.8, level: 'normal' },
        rightLeg: emptySegment,
      },
      fat: {
        leftArm: { kg: 1.2, percent: 211.2, level: 'high' },
        rightArm: emptySegment,
        trunk: { kg: 11.5, percent: 286.8, level: 'high' },
        leftLeg: emptySegment,
        rightLeg: { kg: 0, percent: 0, level: 'low' },
      },
    };
    const inbodyValues = JSON.stringify(values);

    it('stores them on creation and returns them', async () => {
      const { id, inbodyValues: created } = await createRecord({
        inbodyValues,
      });
      expect(created).toEqual(values);

      const response = await send('get', `${path}/${id}`).expect(200);
      expect((response.body as PublicRecord).inbodyValues).toEqual(values);
    });

    it('keeps, replaces and clears them on edit', async () => {
      const { id } = await createRecord({ inbodyValues });
      const edit = async (fields: Record<string, string>) => {
        const response = await send('patch', `${path}/${id}`)
          .field(fields)
          .expect(200);
        return (response.body as PublicRecord).inbodyValues;
      };

      expect(await edit({ comments: 'Hola' })).toEqual(values);
      const changed = { ...values, weight: 77.1 };
      expect(await edit({ inbodyValues: JSON.stringify(changed) })).toEqual(
        changed,
      );
      expect(await edit({ inbodyValues: '' })).toBeNull();
    });

    it('fits in an edit that uses every text field', async () => {
      const { id } = await createRecord();
      await send('patch', `${path}/${id}`)
        .field({
          date: '2026-12-23',
          comments: 'Hola',
          removeFiles: 'diet',
          removePhotos: randomUUID(),
          inbodyValues,
        })
        .expect(200);
    });

    it.each([
      ['text that is not JSON', '{'],
      ['a list', '[]'],
      ['a number', '5'],
      ['missing segments', JSON.stringify({ ...values, lean: undefined })],
      ['null segments', JSON.stringify({ ...values, fat: null })],
      [
        'a missing body part',
        JSON.stringify({ ...values, fat: { ...values.fat, trunk: undefined } }),
      ],
      ['a negative value', JSON.stringify({ ...values, weight: -1 })],
      ['a text value', JSON.stringify({ ...values, weight: '78.5' })],
      [
        'an unknown level',
        JSON.stringify({
          ...values,
          lean: { ...values.lean, trunk: { ...segment, level: 'alto' } },
        }),
      ],
      ['unknown fields', JSON.stringify({ ...values, height: 170 })],
    ])('rejects %s', async (_, invalid) => {
      await send('post')
        .field({ date: '2026-12-22', inbodyValues: invalid })
        .expect(400);
      expect(rows).toHaveLength(0);
    });
  });

  describe('GET', () => {
    it("lists only the user's records, newest date first", async () => {
      const middle = await createRecord({ date: '2026-11-10' });
      const oldest = await createRecord({ date: '2026-10-10' });
      const newest = await createRecord({ date: '2026-12-10' }, ['diet']);
      await createRecord({}, [], otherToken);

      const response = await send('get').expect(200);
      expect(response.body).toEqual([newest, middle, oldest]);
    });

    it('puts the last created first when dates are equal', async () => {
      const first = await createRecord();
      const second = await createRecord();
      rows[0].createdAt = new Date('2026-01-01T00:00:00Z');
      rows[1].createdAt = new Date('2026-01-02T00:00:00Z');
      const response = await send('get').expect(200);
      expect(response.body).toEqual([second, first]);
    });

    it('returns one record to its owner and 404 to anyone else', async () => {
      const record = await createRecord({}, ['inbody']);
      const response = await send('get', `${path}/${record.id}`).expect(200);
      expect(response.body).toEqual(record);

      await send('get', `${path}/${record.id}`, otherToken).expect(404);
      await send('get', `${path}/${randomUUID()}`).expect(404);
      await send('get', `${path}/not-a-uuid`).expect(400);
    });
  });

  describe('PATCH', () => {
    it('keeps whatever is not sent', async () => {
      const record = await createRecord({ comments: 'hola' }, ['diet']);
      const response = await send('patch', `${path}/${record.id}`)
        .field('date', '2026-12-23')
        .expect(200);
      expect(response.body).toEqual({ ...record, date: '2026-12-23' });

      const stored = await send('get', `${path}/${record.id}`).expect(200);
      expect(stored.body).toEqual(response.body);
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('accepts an empty edit', async () => {
      const record = await createRecord({ comments: 'hola' }, ['diet']);
      const response = await send('patch', `${path}/${record.id}`).expect(200);
      expect(response.body).toEqual(record);
    });

    it('clears the comments when they are empty', async () => {
      const { id } = await createRecord({ comments: 'hola' });
      const response = await send('patch', `${path}/${id}`)
        .field('comments', '')
        .expect(200);
      expect((response.body as PublicRecord).comments).toBeNull();
      expect(rows[0].comments).toBeNull();
    });

    it('replaces only the PDF that arrives and deletes the old one', async () => {
      const record = await createRecord({}, ['diet', 'inbody']);
      const oldKey = keyOf(record.id, 'diet');
      const response = await send('patch', `${path}/${record.id}`)
        .attach('diet', pdf, 'nueva.pdf')
        .expect(200);

      const newKey = keyOf(record.id, 'diet');
      expect(newKey).not.toBe(oldKey);
      expect((response.body as PublicRecord).files).toEqual({
        ...record.files,
        diet: { url: `https://cdn.test/${newKey}`, fileName: 'nueva.pdf' },
      });
      expect(deleteFile.mock.calls).toEqual([[oldKey]]);
    });

    it('removes the PDFs listed in removeFiles', async () => {
      const record = await createRecord({}, ['diet', 'inbody', 'routine']);
      const keys = [keyOf(record.id, 'diet'), keyOf(record.id, 'routine')];
      const response = await send('patch', `${path}/${record.id}`)
        .field('removeFiles', 'diet, routine')
        .expect(200);

      expect((response.body as PublicRecord).files).toEqual({
        diet: null,
        inbody: record.files.inbody,
        routine: null,
      });
      expect(deleteFile.mock.calls.flat().sort()).toEqual(keys.sort());
    });

    it('ignores an empty removeFiles and types without a PDF', async () => {
      const record = await createRecord({}, ['diet']);
      await send('patch', `${path}/${record.id}`)
        .field('removeFiles', '')
        .expect(200);
      const response = await send('patch', `${path}/${record.id}`)
        .field('removeFiles', 'routine')
        .expect(200);
      expect(response.body).toEqual(record);
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('ignores a null removeFiles sent as JSON', async () => {
      const record = await createRecord({}, ['diet']);
      const response = await send('patch', `${path}/${record.id}`)
        .send({ removeFiles: null })
        .expect(200);
      expect(response.body).toEqual(record);
    });

    it('keeps a PDF that another edit saved during the upload', async () => {
      const { id } = await createRecord({}, ['diet', 'inbody']);
      const oldKeys = [keyOf(id, 'inbody'), keyOf(id, 'diet')];
      duringNextUpload(() =>
        send('patch', `${path}/${id}`)
          .attach('inbody', pdf, 'inbody-2.pdf')
          .expect(200),
      );
      const response = await send('patch', `${path}/${id}`)
        .attach('diet', pdf, 'diet-2.pdf')
        .expect(200);

      const { files } = response.body as PublicRecord;
      expect(files.diet?.fileName).toBe('diet-2.pdf');
      expect(files.inbody?.fileName).toBe('inbody-2.pdf');
      expect(rows[0].files.inbody?.fileName).toBe('inbody-2.pdf');
      expect(deleteFile.mock.calls.flat()).toEqual(oldKeys);
    });

    it('deletes the PDF that another edit saved for the same type', async () => {
      const { id } = await createRecord({}, ['diet']);
      const originalKey = keyOf(id, 'diet');
      let otherKey = '';
      duringNextUpload(async () => {
        await send('patch', `${path}/${id}`)
          .attach('diet', pdf, 'diet-2.pdf')
          .expect(200);
        otherKey = keyOf(id, 'diet');
      });
      await send('patch', `${path}/${id}`)
        .attach('diet', pdf, 'diet-3.pdf')
        .expect(200);
      expect(rows[0].files.diet?.fileName).toBe('diet-3.pdf');
      expect(deleteFile.mock.calls.flat()).toEqual([originalKey, otherKey]);
    });

    it('returns 404 when the record is deleted during the upload', async () => {
      const { id } = await createRecord();
      duringNextUpload(() => send('delete', `${path}/${id}`).expect(204));
      await send('patch', `${path}/${id}`)
        .attach('diet', pdf, 'a.pdf')
        .expect(404);
      expect(rows).toEqual([]);
      expect(deleteFile.mock.calls).toEqual([[uploadFile.mock.calls[0][0]]]);
    });

    it('locks the row it is about to rewrite', async () => {
      const { id } = await createRecord();
      await send('patch', `${path}/${id}`).field('comments', 'x').expect(200);
      expect(lockedReads()).toHaveLength(1);
    });

    it('prefers the new PDF when its type is also in removeFiles', async () => {
      const { id } = await createRecord({}, ['diet']);
      const oldKey = keyOf(id, 'diet');
      const response = await send('patch', `${path}/${id}`)
        .field('removeFiles', 'diet')
        .attach('diet', pdf, 'nueva.pdf')
        .expect(200);
      expect((response.body as PublicRecord).files.diet?.fileName).toBe(
        'nueva.pdf',
      );
      expect(deleteFile.mock.calls).toEqual([[oldKey]]);
    });

    it('rejects invalid data without touching the record', async () => {
      const record = await createRecord({}, ['diet']);
      uploadFile.mockClear();
      const url = `${path}/${record.id}`;
      await send('patch', url).field('removeFiles', 'diet,other').expect(400);
      await send('patch', url).field('date', '2026-02-30').expect(400);
      await send('patch', url).field('date', '').expect(400);
      await send('patch', url)
        .attach('diet', Buffer.from('text'), 'a.pdf')
        .expect(400);

      const stored = await send('get', url).expect(200);
      expect(stored.body).toEqual(record);
      expect(uploadFile).not.toHaveBeenCalled();
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it('keeps the old PDF and deletes the new one when saving fails', async () => {
      const record = await createRecord({}, ['diet']);
      repository.save.mockRejectedValueOnce(new Error('db down'));
      await send('patch', `${path}/${record.id}`)
        .attach('diet', pdf, 'nueva.pdf')
        .expect(500);
      expect(deleteFile.mock.calls).toEqual([[uploadFile.mock.calls[1][0]]]);
      const stored = await send('get', `${path}/${record.id}`).expect(200);
      expect(stored.body).toEqual(record);
    });

    it("returns 404 for someone else's or a missing record", async () => {
      const { id } = await createRecord();
      await send('patch', `${path}/${id}`, otherToken)
        .attach('diet', pdf, 'a.pdf')
        .expect(404);
      await send('patch', `${path}/${randomUUID()}`).expect(404);
      await send('patch', `${path}/not-a-uuid`).expect(400);
      expect(uploadFile).not.toHaveBeenCalled();
    });
  });

  describe('DELETE', () => {
    it('deletes the record and its PDFs', async () => {
      const { id } = await createRecord({}, ['diet', 'inbody']);
      const keys = [keyOf(id, 'diet'), keyOf(id, 'inbody')];
      const response = await send('delete', `${path}/${id}`).expect(204);
      expect(response.body).toEqual({});
      expect(rows).toEqual([]);
      expect(deleteFile.mock.calls.flat().sort()).toEqual(keys.sort());
      await send('delete', `${path}/${id}`).expect(404);
    });

    it('locks the row so a concurrent edit cannot orphan a PDF', async () => {
      const { id } = await createRecord();
      await send('delete', `${path}/${id}`).expect(204);
      expect(lockedReads()).toHaveLength(1);
    });

    it("does not delete someone else's record", async () => {
      const { id } = await createRecord({}, ['diet']);
      await send('delete', `${path}/${id}`, otherToken).expect(404);
      await send('delete', `${path}/not-a-uuid`).expect(400);
      expect(rows).toHaveLength(1);
      expect(deleteFile).not.toHaveBeenCalled();
    });
  });

  it('requires a valid JWT on every route', async () => {
    const server = app.getHttpServer() as Parameters<typeof request>[0];
    const one = `${path}/${randomUUID()}`;
    await request(server).get(path).expect(401);
    await request(server).get(one).expect(401);
    await request(server).post(path).expect(401);
    await request(server).patch(one).expect(401);
    await request(server).delete(one).expect(401);
  });
});
