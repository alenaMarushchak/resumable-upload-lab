# Resumable Upload Lab

Resumable large file upload with S3 multipart upload.
Node.js, Express, PostgreSQL, S3Proxy as a local S3-compatible storage.

## How it works
1. `POST /uploads` creates a session or returns the active one (user + file hash)
   with the numbers of already uploaded parts.
2. `PUT /uploads/:id/parts/:number` verifies the SHA-256 of the part,
   uploads it to S3, then saves it in the database.
3. `POST /uploads/:id/complete` checks that all parts exist and completes the upload.

## Run
```bash
npm install
docker run -d --name upload-s3 -p 127.0.0.1:9000:80 -e S3PROXY_AUTHORIZATION=none andrewgaul/s3proxy
docker run -d --name upload-db -p 127.0.0.1:5433:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=uploads postgres:17
curl -X PUT http://127.0.0.1:9000/videos
docker cp schema.sql upload-db:/schema.sql
docker exec upload-db psql -U postgres -d uploads -f /schema.sql
node server.js
```

## Try it
```bash
node -e "require('fs').writeFileSync('video.bin', require('crypto').randomBytes(23*1024*1024))"
node client.js video.bin 2   # simulate connection loss after 2 parts
node client.js video.bin     # resume
node verify.js video.bin <key>
node --test upload.test.js   # server must be running
```

## Known limitations
- No authentication; `userId` comes from the request body, no ownership checks.
- File data goes through the API (presigned URLs would avoid this).
- Expired uploads are not aborted in S3 (needs cleanup or a lifecycle rule).
- Concurrent session creation can fail on the unique index and leave an orphan upload.
- A crash after S3 completion but before the DB update is not recovered.
- The whole-file hash is not verified by the server.
- Tested with S3Proxy only, not with real AWS S3. Part size is 5 MiB.