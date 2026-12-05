import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';

const API = 'http://127.0.0.1:3000';
const [, , filePath, failAfter] = process.argv;

async function call(url, options) {
    const res = await fetch(API + url, options);
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
}

const fileHasher = createHash('sha256');
for await (const chunk of createReadStream(filePath)) fileHasher.update(chunk);
const fileHash = fileHasher.digest('hex');
const { size } = await stat(filePath);

const upload = await call('/uploads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: 'olena', fileHash, fileSize: size }),
});
console.log('already uploaded:', upload.uploadedParts);

const done = new Set(upload.uploadedParts);
const total = Math.ceil(size / upload.partSize);
const file = await open(filePath);
let sent = 0;

for (let n = 1; n <= total; n++) {
    if (done.has(n)) continue;
    if (failAfter && sent === Number(failAfter)) {
        console.log('simulated connection loss');
        process.exit(1);
    }
    const offset = (n - 1) * upload.partSize;
    const buffer = Buffer.alloc(Math.min(upload.partSize, size - offset));
    await file.read(buffer, 0, buffer.length, offset);
    await call(`/uploads/${upload.id}/parts/${n}`, {
        method: 'PUT',
        headers: {
            'content-type': 'application/octet-stream',
            'x-chunk-sha256': createHash('sha256').update(buffer).digest('hex'),
        },
        body: buffer,
    });
    console.log(`sent part ${n}/${total}`);
    sent++;
}

await file.close();
console.log(await call(`/uploads/${upload.id}/complete`, { method: 'POST' }));