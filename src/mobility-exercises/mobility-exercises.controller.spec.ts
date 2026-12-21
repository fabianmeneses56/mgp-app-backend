import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { User } from 'src/auth/entities/user.entity';
import { CloudflareR2Module } from 'src/cloudflare-r2/cloudflare-r2.module';
import { CloudflareR2Service } from 'src/cloudflare-r2/cloudflare-r2.service';
import { MobilityExercisesModule } from './mobility-exercises.module';

describe('POST /api/mobility-exercises/files', () => {
  const path = '/api/mobility-exercises/files';
  const pdf = Buffer.from('%PDF-1.7\n%%EOF');
  const uploadFile = jest.fn((key: string) =>
    Promise.resolve(`https://cdn.test/${key}`),
  );
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    const user = { id: 'test-user', isActive: true };
    const module = await Test.createTestingModule({
      imports: [CloudflareR2Module, MobilityExercisesModule],
    })
      .overrideProvider(ConfigService)
      .useValue({ get: () => 'test-secret' })
      .overrideProvider(getRepositoryToken(User))
      .useValue({ findOneBy: jest.fn().mockResolvedValue(user) })
      .overrideProvider(CloudflareR2Service)
      .useValue({ uploadFile })
      .compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    token = app.get(JwtService).sign({ id: user.id });
  });

  beforeEach(() => uploadFile.mockClear());
  afterAll(async () => {
    await app.close();
  });

  function post() {
    return request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${token}`);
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
      expect(response.body).toEqual({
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
});
