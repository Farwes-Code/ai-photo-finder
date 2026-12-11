import { ConflictException } from '@nestjs/common';
import type { UserDto } from '@ai-photo-finder/shared';
import { ProcessingService } from './processing.service';

/**
 * Exercises the processing state machine against a small in-memory store that
 * honours the conditional `where` clauses the service relies on for idempotency.
 */

type Row = Record<string, any>;

function matches(row: Row, where: Record<string, any> = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond) return cond.in.includes(row[key]);
      if ('not' in cond) return row[key] !== cond.not;
    }
    return row[key] === cond;
  });
}

function applyData(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && 'increment' in value) {
      row[key] = (row[key] ?? 0) + value.increment;
    } else {
      row[key] = value;
    }
  }
}

function createStore() {
  const tables: Record<string, Row[]> = { photo: [], processingJob: [], event: [], auditLog: [] };
  const delegate = (name: string) => ({
    findUnique: async ({ where }: { where: Row }) => tables[name].find((r) => matches(r, where)) ?? null,
    findFirst: async ({ where }: { where: Row }) => tables[name].find((r) => matches(r, where)) ?? null,
    findMany: async ({ where }: { where?: Row } = {}) => tables[name].filter((r) => matches(r, where)),
    create: async ({ data }: { data: Row }) => {
      // Mirror Prisma schema defaults so the fake matches the real database.
      const defaults = name === 'processingJob' ? { totalItems: 0, completedItems: 0, failedItems: 0, errorMessage: null } : {};
      const row = { id: `${name}-${tables[name].length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...defaults, ...data };
      tables[name].push(row);
      return row;
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = tables[name].find((r) => matches(r, where));
      if (!row) throw new Error('not found');
      applyData(row, data);
      return row;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const rows = tables[name].filter((r) => matches(r, where));
      rows.forEach((r) => applyData(r, data));
      return { count: rows.length };
    },
  });
  return {
    tables,
    prisma: {
      photo: delegate('photo'),
      processingJob: delegate('processingJob'),
      event: delegate('event'),
      auditLog: delegate('auditLog'),
    },
  };
}

describe('ProcessingService state machine', () => {
  const user: UserDto = {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Admin',
    email: 'admin@aiphotofinder.local',
    role: 'ADMIN',
    createdAt: new Date().toISOString(),
  };
  const eventId = '33333333-3333-3333-3333-333333333333';

  function build() {
    const store = createStore();
    const photoQueue = { addBulk: jest.fn().mockResolvedValue([]) };
    const clusterQueue = { add: jest.fn().mockResolvedValue({}) };
    const eventsService = { findOne: jest.fn().mockResolvedValue({}) };
    const service = new ProcessingService(
      store.prisma as any,
      eventsService as any,
      photoQueue as any,
      clusterQueue as any,
    );
    return { store, service, photoQueue, clusterQueue };
  }

  function seedPhotos(store: ReturnType<typeof createStore>, count: number, status = 'QUEUED') {
    for (let i = 0; i < count; i += 1) {
      store.tables.photo.push({ id: `photo-${i}`, eventId, processingStatus: status });
    }
    store.tables.event.push({ id: eventId, status: 'ACTIVE' });
  }

  it('creates one job, enqueues one task per photo, and moves the event to PROCESSING', async () => {
    const { store, service, photoQueue } = build();
    seedPhotos(store, 3, 'QUEUED');

    const job = await service.startEventProcessing(eventId, {}, user);

    expect(job.totalItems).toBe(3);
    expect(job.status).toBe('QUEUED');
    expect(photoQueue.addBulk).toHaveBeenCalledTimes(1);
    const payloads = photoQueue.addBulk.mock.calls[0][0];
    expect(payloads).toHaveLength(3);
    expect(payloads[0].opts.attempts).toBe(3);
    expect(store.tables.event[0].status).toBe('PROCESSING');
  });

  it('refuses to start a second run while one is active', async () => {
    const { store, service } = build();
    seedPhotos(store, 2);
    await service.startEventProcessing(eventId, {}, user);
    await expect(service.startEventProcessing(eventId, {}, user)).rejects.toBeInstanceOf(ConflictException);
  });

  it('counts a photo exactly once even when the same success is delivered twice', async () => {
    const { store, service } = build();
    seedPhotos(store, 2);
    const job = await service.startEventProcessing(eventId, {}, user);
    await service.markItemRunning(job.id);
    store.tables.photo[0].processingStatus = 'PROCESSING';

    await service.recordItemSuccess(job.id, 'photo-0');
    await service.recordItemSuccess(job.id, 'photo-0'); // duplicate delivery

    const row = store.tables.processingJob[0];
    expect(row.completedItems).toBe(1);
    expect(row.status).toBe('RUNNING');
  });

  it('finalises as COMPLETED, moves the event back to ACTIVE, and enqueues clustering', async () => {
    const { store, service, clusterQueue } = build();
    seedPhotos(store, 2);
    const job = await service.startEventProcessing(eventId, {}, user);
    await service.markItemRunning(job.id);
    for (const p of store.tables.photo) p.processingStatus = 'PROCESSING';

    await service.recordItemSuccess(job.id, 'photo-0');
    await service.recordItemSuccess(job.id, 'photo-1');

    expect(store.tables.processingJob[0].status).toBe('COMPLETED');
    expect(store.tables.event[0].status).toBe('ACTIVE');
    expect(clusterQueue.add).toHaveBeenCalledTimes(1);
  });

  it('finalises as PARTIAL when some photos fail, and still clusters the successful ones', async () => {
    const { store, service, clusterQueue } = build();
    seedPhotos(store, 2);
    const job = await service.startEventProcessing(eventId, {}, user);
    await service.markItemRunning(job.id);
    for (const p of store.tables.photo) p.processingStatus = 'PROCESSING';

    await service.recordItemSuccess(job.id, 'photo-0');
    await service.recordItemFailure(job.id, 'photo-1', 'unreadable image');

    const row = store.tables.processingJob[0];
    expect(row.status).toBe('PARTIAL');
    expect(row.failedItems).toBe(1);
    expect(row.errorMessage).toContain('unreadable image');
    expect(clusterQueue.add).toHaveBeenCalledTimes(1);
  });

  it('finalises as FAILED without clustering when nothing succeeded', async () => {
    const { store, service, clusterQueue } = build();
    seedPhotos(store, 1);
    const job = await service.startEventProcessing(eventId, {}, user);
    await service.markItemRunning(job.id);
    store.tables.photo[0].processingStatus = 'PROCESSING';

    await service.recordItemFailure(job.id, 'photo-0', 'boom');

    expect(store.tables.processingJob[0].status).toBe('FAILED');
    expect(clusterQueue.add).not.toHaveBeenCalled();
  });

  it('counts a photo deleted mid-run as failed so the run can still finish', async () => {
    const { store, service } = build();
    seedPhotos(store, 1);
    const job = await service.startEventProcessing(eventId, {}, user);
    await service.markItemRunning(job.id);
    store.tables.photo.length = 0; // photo removed by an admin

    await service.recordItemFailure(job.id, 'photo-0', 'Photo was deleted', { photoMissing: true });

    expect(store.tables.processingJob[0].failedItems).toBe(1);
    expect(store.tables.processingJob[0].status).toBe('FAILED');
  });

  it('retries only failed photos and resets the counters consistently', async () => {
    const { store, service, photoQueue } = build();
    seedPhotos(store, 3);
    const job = await service.startEventProcessing(eventId, {}, user);
    await service.markItemRunning(job.id);
    store.tables.photo[0].processingStatus = 'PROCESSING';
    store.tables.photo[1].processingStatus = 'PROCESSING';
    store.tables.photo[2].processingStatus = 'PROCESSING';
    await service.recordItemSuccess(job.id, 'photo-0');
    await service.recordItemFailure(job.id, 'photo-1', 'timeout');
    await service.recordItemFailure(job.id, 'photo-2', 'timeout');
    expect(store.tables.processingJob[0].status).toBe('PARTIAL');

    photoQueue.addBulk.mockClear();
    await service.retryJob(job.id, user);

    const retried = photoQueue.addBulk.mock.calls[0][0].map((j: any) => j.data.photoId).sort();
    expect(retried).toEqual(['photo-1', 'photo-2']);
    const row = store.tables.processingJob[0];
    expect(row.status).toBe('RUNNING');
    expect(row.failedItems).toBe(0);
    expect(row.totalItems).toBe(3); // 1 completed + 2 retried
  });
});
