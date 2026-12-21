import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { User } from 'src/auth/entities/user.entity';
import { CloudflareR2Module } from 'src/cloudflare-r2/cloudflare-r2.module';
import { CloudflareR2Service } from 'src/cloudflare-r2/cloudflare-r2.service';
import { MobilityExerciseFile } from './entities/mobility-exercise-file.entity';
import { MobilityExercisesModule } from './mobility-exercises.module';

type FileRow = Omit<MobilityExerciseFile, 'user'> & { user: { id: string } };
type FindOptions = {
  select: Record<string, boolean>;
  where: { id?: string; user: { id: string } };
  order?: { createdAt: 'DESC' };
};

function pick(row: FileRow, select: Record<string, boolean>) {
  return Object.fromEntries(
    Object.entries(row).filter(([field]) => select[field]),
  );
}

function matches(row: FileRow, { id, user }: FindOptions['where']) {
  return row.user.id === user.id && (id === undefined || row.id === id);
}

describe('/api/mobility-exercises/files', () => {
  const path = '/api/mobility-exercises/files';
  const pdf = Buffer.from('%PDF-1.7\n%%EOF');
  const uploadFile = jest.fn((key: string) =>
    Promise.resolve(`https://cdn.test/${key}`),
  );
  const deleteFile = jest.fn<Promise<void>, [string]>(() => Promise.resolve());
  let rows: FileRow[] = [];
  const fileRepository = {
    create: (data: Partial<FileRow>) => data,
    save: jest.fn((data: FileRow) => {
      const row = { ...data, id: randomUUID(), createdAt: new Date() };
      rows.push(row);
      return Promise.resolve(row);
    }),
    findOneBy: ({ id, user }: { id: string; user: { id: string } }) =>
      Promise.resolve(
        rows.find((row) => row.id === id && row.user.id === user.id) ?? null,
      ),
    find: ({ select, where, order }: FindOptions) => {
      const found = rows.filter((row) => matches(row, where));
      if (order) {
        found.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      }
      return Promise.resolve(found.map((row) => pick(row, select)));
    },
    findOne: ({ select, where }: FindOptions) => {
      const row = rows.find((candidate) => matches(candidate, where));
      return Promise.resolve(row ? pick(row, select) : null);
    },
    remove: (row: FileRow) => {
      rows = rows.filter(({ id }) => id !== row.id);
      return Promise.resolve(row);
    },
  };
  const ownerId = randomUUID();
  const otherId = randomUUID();
  let app: INestApplication;
  let token: string;
  let otherToken: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [CloudflareR2Module, MobilityExercisesModule],
    })
      .overrideProvider(ConfigService)
      .useValue({ get: () => 'test-secret' })
      .overrideProvider(getRepositoryToken(User))
      .useValue({
        findOneBy: ({ id }: { id: string }) =>
          Promise.resolve({ id, isActive: true }),
      })
      .overrideProvider(getRepositoryToken(MobilityExerciseFile))
      .useValue(fileRepository)
      .overrideProvider(CloudflareR2Service)
      .useValue({ uploadFile, deleteFile })
      .compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    token = app.get(JwtService).sign({ id: ownerId });
    otherToken = app.get(JwtService).sign({ id: otherId });
  });

  beforeEach(() => {
    rows = [];
    uploadFile.mockClear();
    deleteFile.mockClear();
    fileRepository.save.mockClear();
  });
  afterAll(async () => {
    await app.close();
  });

  function post() {
    return request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${token}`);
  }

  async function uploadPdf() {
    const response = await post().attach('file', pdf, 'test.pdf').expect(201);
    return (response.body as { id: string }).id;
  }

  function get(url: string, as = token) {
    return request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${as}`);
  }

  function remove(id: string, as = token) {
    return request(app.getHttpServer())
      .delete(`${path}/${id}`)
      .set('Authorization', `Bearer ${as}`);
  }

  it.each([
    ['application/pdf', 'pdf', pdf],
    ['image/jpeg', 'jpg', Buffer.from('ffd8ffe000104a464946', 'hex')],
    [
      'image/png',
      'png',
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
    ],
    ['image/webp', 'webp', Buffer.from('RIFF0000WEBPVP8 ')],
  ] as const)(
    'uploads %s with a server-generated key',
    async (mimeType, extension, data) => {
      const response = await post()
        .attach('file', data, { filename: 'custom.bin', contentType: mimeType })
        .expect(201);
      expect(uploadFile).toHaveBeenCalledTimes(1);
      const [[key]] = uploadFile.mock.calls;
      expect(key).toMatch(
        new RegExp(`^mobility-exercises/[a-f0-9-]{36}\\.${extension}$`),
      );
      expect(uploadFile).toHaveBeenCalledWith(key, data, mimeType);
      expect(rows).toEqual([
        expect.objectContaining({
          key,
          url: `https://cdn.test/${key}`,
          mimeType,
          sizeBytes: data.length,
          user: { id: ownerId },
        }),
      ]);
      expect(response.body).toEqual({
        id: rows[0].id,
        url: `https://cdn.test/${key}`,
        mimeType,
      });
    },
  );

  it('requires a valid JWT', async () => {
    await request(app.getHttpServer())
      .post(path)
      .attach('file', pdf, 'test.pdf')
      .expect(401);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('requires exactly one file in the file field', async () => {
    await post().expect(400);
    await post().attach('image', pdf, 'test.pdf').expect(400);
    await post()
      .field('name', 'extra')
      .attach('file', pdf, 'test.pdf')
      .expect(400);
    await post()
      .attach('file', pdf, 'a.pdf')
      .attach('file', pdf, 'b.pdf')
      .expect(400);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('rejects unsupported, empty and mislabeled files', async () => {
    await post().attach('file', Buffer.from('text'), 'test.txt').expect(400);
    await post().attach('file', Buffer.alloc(0), 'test.pdf').expect(400);
    await post().attach('file', pdf, 'test.png').expect(400);
    await post().attach('file', Buffer.from('text'), 'test.pdf').expect(400);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('allows 5 MiB and rejects larger files before upload', async () => {
    const data = Buffer.alloc(5 * 1024 * 1024 + 1);
    pdf.copy(data);
    await post().attach('file', data.subarray(0, -1), 'test.pdf').expect(201);
    await post().attach('file', data, 'test.pdf').expect(413);
    expect(uploadFile).toHaveBeenCalledTimes(1);
  });

  it('deletes the R2 object when saving the row fails', async () => {
    fileRepository.save.mockRejectedValueOnce(new Error('db down'));
    await post().attach('file', pdf, 'test.pdf').expect(500);
    const [[key]] = uploadFile.mock.calls;
    expect(deleteFile).toHaveBeenCalledWith(key);
    expect(rows).toEqual([]);
  });

  it('lets the owner delete a file, removing the row and the R2 object', async () => {
    const id = await uploadPdf();
    const [[key]] = uploadFile.mock.calls;

    await remove(id).expect(204);
    expect(rows).toEqual([]);
    expect(deleteFile).toHaveBeenCalledWith(key);

    await remove(id).expect(404);
    expect(deleteFile).toHaveBeenCalledTimes(1);
  });

  it("does not let a user delete someone else's file", async () => {
    const id = await uploadPdf();
    await remove(id, otherToken).expect(404);
    expect(rows).toHaveLength(1);
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('validates the id and requires a valid JWT to delete', async () => {
    await remove('not-a-uuid').expect(400);
    await request(app.getHttpServer())
      .delete(`${path}/${randomUUID()}`)
      .expect(401);
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it("lists only the user's files, newest first, without the R2 key", async () => {
    const first = await uploadPdf();
    const second = await uploadPdf();
    rows[0].createdAt = new Date('2026-01-01T00:00:00Z');
    rows[1].createdAt = new Date('2026-02-01T00:00:00Z');
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${otherToken}`)
      .attach('file', pdf, 'test.pdf')
      .expect(201);

    const response = await get(path).expect(200);
    expect(response.body).toEqual([
      {
        id: second,
        url: rows[1].url,
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        createdAt: '2026-02-01T00:00:00.000Z',
      },
      {
        id: first,
        url: rows[0].url,
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('returns an empty list when the user has no files', async () => {
    const response = await get(path).expect(200);
    expect(response.body).toEqual([]);
  });

  it('returns one file to its owner and 404 to anyone else', async () => {
    const id = await uploadPdf();

    const response = await get(`${path}/${id}`).expect(200);
    expect(response.body).toEqual({
      id,
      url: rows[0].url,
      mimeType: 'application/pdf',
      sizeBytes: pdf.length,
      createdAt: rows[0].createdAt.toISOString(),
    });

    await get(`${path}/${id}`, otherToken).expect(404);
    await get(`${path}/${randomUUID()}`).expect(404);
  });

  it('validates the id and requires a valid JWT to read', async () => {
    await get(`${path}/not-a-uuid`).expect(400);
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer())
      .get(`${path}/${randomUUID()}`)
      .expect(401);
  });
});
