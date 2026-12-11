import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StorageService } from '../storage/storage.service';
import { ZipBuilderService } from './zip-builder.service';

/**
 * End-to-end ZIP check with real files and a real archiver stream, using local
 * storage and an in-memory stand-in for the Prisma calls it makes.
 */

const PYTHON = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');

const ARCHIVE_READER = `import sys, zipfile, json, hashlib
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None, "CRC check failed"
out = {}
for info in z.infolist():
    out[info.filename] = hashlib.sha256(z.read(info)).hexdigest()
print(json.dumps(out))
`;

/** Reads entries with Python's zipfile. The script is written to a file, so no shell quoting is involved. */
function readArchiveEntries(archivePath: string): Record<string, string> {
  const scriptPath = join(tmpdir(), `zip-reader-${randomUUID()}.py`);
  writeFileSync(scriptPath, ARCHIVE_READER, 'utf-8');
  try {
    const output = execFileSync(PYTHON, [scriptPath, archivePath], { encoding: 'utf-8' });
    return JSON.parse(output) as Record<string, string>;
  } finally {
    unlinkSync(scriptPath);
  }
}

type Row = Record<string, any>;

function fakePrisma(seed: { job: Row; photos: Row[] }) {
  const jobs = new Map<string, Row>([[seed.job.id, { ...seed.job }]]);
  const photos = seed.photos;
  return {
    jobs,
    prisma: {
      downloadJob: {
        findUnique: async ({ where }: { where: { id: string } }) => jobs.get(where.id) ?? null,
        findMany: async ({ where }: { where: Record<string, any> }) =>
          [...jobs.values()].filter(
            (j) =>
              j.status === where.status &&
              (where.expiresAt ? j.expiresAt && j.expiresAt.getTime() < where.expiresAt.lt.getTime() : true),
          ),
        update: async ({ where, data }: { where: { id: string }; data: Row }) => {
          const current = jobs.get(where.id);
          if (!current) throw new Error('not found');
          Object.assign(current, data);
          return current;
        },
      },
      photo: {
        findMany: async ({ where }: { where: { id: { in: string[] }; eventId: string } }) =>
          photos.filter((p) => where.id.in.includes(p.id) && p.eventId === where.eventId),
      },
    },
  };
}

function config(values: Record<string, string>) {
  return { get: (key: string, fallback?: string) => values[key] ?? fallback } as any;
}

describe('ZipBuilderService (real archive, local storage)', () => {
  let root: string;
  let storage: StorageService;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zip-spec-storage-'));
    storage = new StorageService(config({ STORAGE_DRIVER: 'local', LOCAL_STORAGE_PATH: root }));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function seedPhoto(eventId: string, fileName: string, bytes: Buffer) {
    const id = randomUUID();
    const storageKey = `events/${eventId}/originals/${id}.jpg`;
    mkdirSync(join(root, `events/${eventId}/originals`), { recursive: true });
    writeFileSync(join(root, storageKey), bytes);
    return { id, eventId, fileName, storageKey, bytes };
  }

  function sha(buffer: Buffer) {
    return createHash('sha256').update(buffer).digest('hex');
  }

  it('builds a ZIP whose entries are byte-identical to the originals', async () => {
    const eventId = randomUUID();
    const userId = randomUUID();
    const payloadA = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 37) % 256));
    const payloadB = Buffer.from(Array.from({ length: 150_000 }, (_, i) => (i * 91 + 7) % 256));
    const a = seedPhoto(eventId, 'IMG_0001.jpg', payloadA);
    const b = seedPhoto(eventId, 'IMG_0002.png', payloadB);

    const jobId = randomUUID();
    const { prisma, jobs } = fakePrisma({
      job: { id: jobId, userId, eventId, status: 'QUEUED', selectedPhotoIds: [a.id, b.id], totalPhotos: 2 },
      photos: [a, b],
    });
    const builder = new ZipBuilderService(prisma as any, storage, config({ DOWNLOAD_TTL_HOURS: '24' }));

    await builder.build(jobId);

    const job = jobs.get(jobId)!;
    expect(job.status).toBe('COMPLETED');
    expect(job.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(job.processedPhotos).toBe(2);

    const archivePath = join(root, job.zipStorageKey);
    expect(existsSync(archivePath)).toBe(true);

    const entries = readArchiveEntries(archivePath);
    expect(entries).toEqual({ 'IMG_0001.jpg': sha(payloadA), 'IMG_0002.png': sha(payloadB) });
  });

  it('keeps every entry when two selected photos share a file name', async () => {
    const eventId = randomUUID();
    const first = seedPhoto(eventId, 'DSC.jpg', Buffer.from('first-image'));
    const second = seedPhoto(eventId, 'dsc.jpg', Buffer.from('second-image'));
    const jobId = randomUUID();
    const { prisma, jobs } = fakePrisma({
      job: {
        id: jobId,
        userId: randomUUID(),
        eventId,
        status: 'QUEUED',
        selectedPhotoIds: [first.id, second.id],
        totalPhotos: 2,
      },
      photos: [first, second],
    });
    const builder = new ZipBuilderService(prisma as any, storage, config({}));
    await builder.build(jobId);

    const archivePath = join(root, jobs.get(jobId)!.zipStorageKey);
    const names = Object.keys(readArchiveEntries(archivePath));
    expect(names).toEqual(['DSC.jpg', 'dsc (2).jpg']);
  });

  it('marks the job FAILED and raises when a selected original is missing', async () => {
    const eventId = randomUUID();
    const present = seedPhoto(eventId, 'ok.jpg', Buffer.from('ok'));
    const missingId = randomUUID();
    const jobId = randomUUID();
    const { prisma, jobs } = fakePrisma({
      job: {
        id: jobId,
        userId: randomUUID(),
        eventId,
        status: 'QUEUED',
        selectedPhotoIds: [present.id, missingId],
        totalPhotos: 2,
      },
      photos: [present],
    });
    const builder = new ZipBuilderService(prisma as any, storage, config({}));

    await expect(builder.build(jobId)).rejects.toThrow(/no longer available/);
    expect(jobs.get(jobId)!.status).toBe('FAILED');
    expect(jobs.get(jobId)!.errorMessage).toMatch(/no longer available/);
  });

  it('does not rebuild a job that is already completed', async () => {
    const jobId = randomUUID();
    const { prisma, jobs } = fakePrisma({
      job: {
        id: jobId,
        userId: randomUUID(),
        eventId: randomUUID(),
        status: 'COMPLETED',
        selectedPhotoIds: [],
        totalPhotos: 1,
      },
      photos: [],
    });
    const builder = new ZipBuilderService(prisma as any, storage, config({}));
    await builder.build(jobId);
    expect(jobs.get(jobId)!.status).toBe('COMPLETED');
  });

  it('removes expired archives from storage and marks the job EXPIRED', async () => {
    const eventId = randomUUID();
    const key = `downloads/user/expired.zip`;
    mkdirSync(join(root, 'downloads/user'), { recursive: true });
    writeFileSync(join(root, key), 'zip');
    const jobId = randomUUID();
    const { prisma, jobs } = fakePrisma({
      job: {
        id: jobId,
        userId: randomUUID(),
        eventId,
        status: 'COMPLETED',
        zipStorageKey: key,
        expiresAt: new Date(Date.now() - 60_000),
        selectedPhotoIds: [],
        totalPhotos: 1,
      },
      photos: [],
    });
    const builder = new ZipBuilderService(prisma as any, storage, config({}));

    const removed = await builder.cleanupExpired();

    expect(removed).toBe(1);
    expect(existsSync(join(root, key))).toBe(false);
    expect(jobs.get(jobId)!.status).toBe('EXPIRED');
    expect(jobs.get(jobId)!.zipStorageKey).toBeNull();
  });
});