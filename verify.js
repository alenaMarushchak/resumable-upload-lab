import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { s3, BUCKET } from './s3.js';

const [, , filePath, key] = process.argv;

async function sha256(stream) {
    const hash = createHash('sha256');
    for await (const chunk of stream) hash.update(chunk);
    return hash.digest('hex');
}

const { Body } = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
const local = await sha256(createReadStream(filePath));
const remote = await sha256(Body);

console.log({ local, remote });
console.log(local === remote ? 'OK: files match' : 'FAIL: files differ');
process.exitCode = local === remote ? 0 : 1;