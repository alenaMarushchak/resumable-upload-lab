import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const API = 'http://127.0.0.1:3000';
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

const start = async (body) => {
    const res = await fetch(`${API}/uploads`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    return res.json();
};

const putPart = (id, n, buf, hash = sha(buf)) =>
    fetch(`${API}/uploads/${id}/parts/${n}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream', 'x-chunk-sha256': hash },
        body: buf,
    });

const complete = (id) => fetch(`${API}/uploads/${id}/complete`, { method: 'POST' });

test('resume, bad hash, duplicate part, complete', async () => {
    const first = randomBytes(5 * 1024 * 1024);
    const second = randomBytes(10);
    const file = Buffer.concat([first, second]);
    const meta = { userId: randomUUID(), fileHash: sha(file), fileSize: file.length };
    const { id, partSize } = await start(meta);
    assert.equal(partSize, first.length);

    assert.equal((await putPart(id, 1, first, 'wrong')).status, 422);
    assert.deepEqual((await start(meta)).uploadedParts, []);

    assert.equal((await putPart(id, 1, first)).status, 200);
    assert.equal((await putPart(id, 1, first)).status, 200);

    const resumed = await start(meta);
    assert.equal(resumed.id, id);
    assert.deepEqual(resumed.uploadedParts, [1]);

    assert.equal((await complete(id)).status, 409);
    assert.equal((await putPart(id, 2, second)).status, 200);
    assert.equal((await complete(id)).status, 200);
    assert.equal((await complete(id)).status, 200);
});