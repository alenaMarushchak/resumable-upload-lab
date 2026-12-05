import express from 'express';
import { createHash } from 'node:crypto';
import { UploadPartCommand, CompleteMultipartUploadCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { CreateMultipartUploadCommand } from '@aws-sdk/client-s3';
import { pool } from './db.js';
import { s3, BUCKET } from './s3.js';

const PART_SIZE = 5 * 1024 * 1024; // small chunks for lab

const app = express();
app.use(express.json());

app.post('/uploads', async (req, res) => {
    const { userId, fileHash, fileSize } = req.body ?? {};
    if (!userId || !fileHash || !Number.isInteger(fileSize) || fileSize <= 0) {
        return res.status(400).json({ error: 'invalid input' });
    }

    await pool.query(
        `UPDATE uploads SET status = 'ABORTED'
     WHERE user_id = $1 AND file_hash = $2
       AND status = 'IN_PROGRESS' AND expires_at < now()`,
        [userId, fileHash],
    );

    const { rows } = await pool.query(
        `SELECT id, part_size FROM uploads
         WHERE user_id = $1 AND file_hash = $2 AND status = 'IN_PROGRESS'`,
        [userId, fileHash],
    );
    const existing = rows[0];

    if (existing) {
        const parts = await pool.query(
            `SELECT chunk_number FROM upload_parts
       WHERE upload_id = $1 ORDER BY chunk_number`,
            [existing.id],
        );
        return res.status(200).json({
            id: existing.id,
            partSize: existing.part_size,
            uploadedParts: parts.rows.map((row) => row.chunk_number),
        });
    }

    const id = randomUUID();
    const key = `${userId}/${id}`;
    const { UploadId } = await s3.send(
        new CreateMultipartUploadCommand({ Bucket: BUCKET, Key: key }),
    );
    await pool.query(
        `INSERT INTO uploads (id, user_id, file_hash, file_size, part_size,
                          s3_key, s3_upload_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '24 hours')`,
        [id, userId, fileHash, fileSize, PART_SIZE, key, UploadId],
    );
    res.status(201).json({ id, partSize: PART_SIZE, uploadedParts: [] });
});

async function findUpload(id) {
    const { rows } = await pool.query(
        'SELECT *, expires_at < now() AS expired FROM uploads WHERE id = $1', [id]);
    return rows[0];
}

app.put('/uploads/:id/parts/:number',
    express.raw({ type: 'application/octet-stream', limit: '6mb' }),
    async (req, res) => {
        const upload = await findUpload(req.params.id);
        if (!upload) return res.status(404).json({ error: 'not found' });
        if (upload.status !== 'IN_PROGRESS' || upload.expired) {
            return res.status(409).json({ error: 'upload is not active' });
        }

        const number = Number(req.params.number);
        const size = Number(upload.file_size);
        const total = Math.ceil(size / upload.part_size);
        if (!Number.isInteger(number) || number < 1 || number > total) {
            return res.status(400).json({ error: 'bad part number' });
        }
        const expected = number < total
            ? upload.part_size : size - upload.part_size * (total - 1);
        if (!Buffer.isBuffer(req.body) || req.body.length !== expected) {
            return res.status(400).json({ error: 'bad part size' });
        }

        const hash = createHash('sha256').update(req.body).digest('hex');
        if (hash !== req.get('x-chunk-sha256')) {
            return res.status(422).json({ error: 'hash mismatch' });
        }
        const { ETag } = await s3.send(new UploadPartCommand({
            Bucket: BUCKET, Key: upload.s3_key, UploadId: upload.s3_upload_id,
            PartNumber: number, Body: req.body,
        }));
        await pool.query(
            `INSERT INTO upload_parts (upload_id, chunk_number, etag, chunk_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (upload_id, chunk_number)
       DO UPDATE SET etag = EXCLUDED.etag, chunk_hash = EXCLUDED.chunk_hash`,
            [upload.id, number, ETag, hash]);
        res.json({ number });
    });

app.post('/uploads/:id/complete', async (req, res) => {
    const upload = await findUpload(req.params.id);
    if (!upload) return res.status(404).json({ error: 'not found' });
    if (upload.status === 'COMPLETED') return res.json({ status: 'COMPLETED' });
    if (upload.status !== 'IN_PROGRESS' || upload.expired) {
        return res.status(409).json({ error: 'upload is not active' });
    }

    const { rows } = await pool.query(
        `SELECT chunk_number, etag FROM upload_parts
     WHERE upload_id = $1 ORDER BY chunk_number`, [upload.id]);
    const total = Math.ceil(Number(upload.file_size) / upload.part_size);
    if (rows.length !== total) {
        return res.status(409).json({ error: 'missing parts', have: rows.length, total });
    }

    await s3.send(new CompleteMultipartUploadCommand({
        Bucket: BUCKET, Key: upload.s3_key, UploadId: upload.s3_upload_id,
        MultipartUpload: {
            Parts: rows.map((r) => ({ PartNumber: r.chunk_number, ETag: r.etag })),
        },
    }));
    await pool.query(`UPDATE uploads SET status = 'COMPLETED' WHERE id = $1`, [upload.id]);
    res.json({ status: 'COMPLETED', key: upload.s3_key });
});
app.listen(3000, () => console.log('http://localhost:3000'));