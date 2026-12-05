import { S3Client } from '@aws-sdk/client-s3';

export const BUCKET = 'videos';

export const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: 'http://127.0.0.1:9000',
    forcePathStyle: true,
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    requestChecksumCalculation: 'WHEN_REQUIRED', 
    responseChecksumValidation: 'WHEN_REQUIRED',
});