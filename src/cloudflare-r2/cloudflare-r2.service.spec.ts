import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';
import { CloudflareR2Service } from './cloudflare-r2.service';

describe('CloudflareR2Service', () => {
  afterEach(() => jest.restoreAllMocks());

  it('logs the key when R2 fails to delete, without throwing', async () => {
    const failure = new Error('r2 down');
    jest.spyOn(S3Client.prototype, 'send').mockImplementation(() => {
      throw failure;
    });
    const logError = jest.spyOn(Logger.prototype, 'error').mockReturnValue();
    const service = new CloudflareR2Service({
      get: () => 'test',
    } as unknown as ConfigService);

    await service.deleteFile('tracking-records/a.pdf');

    expect(logError).toHaveBeenCalledWith(
      'Failed to delete R2 object tracking-records/a.pdf',
      failure,
    );
  });
});
