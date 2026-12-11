import {
  ClusterPoint,
  ClusterSeed,
  cosineDistance,
  clusterFaces,
  decideAssignment,
  normalizeVector,
  parseVector,
  validateThresholds,
} from './clustering';

const T = { autoMaxDistance: 0.45, reviewMaxDistance: 0.6 };

const vec = (...values: number[]) => normalizeVector(Float32Array.from(values));

function ids(prefix: string) {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

describe('clustering primitives', () => {
  it('parses pgvector text output', () => {
    expect(Array.from(parseVector('[1,2.5,-3]'))).toEqual([1, 2.5, -3]);
  });

  it('normalises to unit length and keeps zero vectors zero', () => {
    const v = normalizeVector(Float32Array.from([3, 4]));
    expect(Math.hypot(v[0], v[1])).toBeCloseTo(1, 6);
    expect(Array.from(normalizeVector(Float32Array.from([0, 0])))).toEqual([0, 0]);
  });

  it('computes cosine distance bounds', () => {
    expect(cosineDistance(vec(1, 0), vec(1, 0))).toBeCloseTo(0, 6);
    expect(cosineDistance(vec(1, 0), vec(0, 1))).toBeCloseTo(1, 6);
    expect(cosineDistance(vec(1, 0), vec(-1, 0))).toBeCloseTo(2, 6);
  });

  it('rejects inconsistent thresholds', () => {
    expect(() => validateThresholds({ autoMaxDistance: 0.7, reviewMaxDistance: 0.5 })).toThrow();
    expect(() => validateThresholds({ autoMaxDistance: 0, reviewMaxDistance: 0.5 })).toThrow();
    expect(() => validateThresholds(T)).not.toThrow();
  });
});

describe('decideAssignment', () => {
  it('creates a new person when there is no candidate', () => {
    expect(decideAssignment(null, T)).toEqual({ kind: 'NEW' });
  });

  it('assigns automatically below the auto threshold', () => {
    expect(decideAssignment({ personId: 'p', distance: 0.3 }, T)).toEqual({
      kind: 'ASSIGN',
      personId: 'p',
      distance: 0.3,
    });
  });

  it('never assigns automatically inside the review band', () => {
    expect(decideAssignment({ personId: 'p', distance: 0.5 }, T).kind).toBe('REVIEW');
  });

  it('creates a new person beyond the review threshold', () => {
    expect(decideAssignment({ personId: 'p', distance: 0.9 }, T).kind).toBe('NEW');
  });
});

describe('clusterFaces', () => {
  it('groups near-identical faces of the same person', () => {
    const points: ClusterPoint[] = [
      { id: 'a', vector: vec(1, 0.02, 0), confidence: 0.99 },
      { id: 'b', vector: vec(1, 0.0, 0.03), confidence: 0.95 },
      { id: 'c', vector: vec(0.98, 0.05, 0), confidence: 0.9 },
    ];
    const outcome = clusterFaces(points, [], T, ids('p'));

    expect(outcome.newPersonIds).toHaveLength(1);
    const personIds = new Set(outcome.assignments.map((a) => a.personId));
    expect(personIds.size).toBe(1);
    expect(outcome.review).toHaveLength(0);
  });

  it('separates clearly different people', () => {
    const points: ClusterPoint[] = [
      { id: 'a', vector: vec(1, 0, 0), confidence: 0.99 },
      { id: 'b', vector: vec(0, 1, 0), confidence: 0.98 },
      { id: 'c', vector: vec(0, 0, 1), confidence: 0.97 },
    ];
    const outcome = clusterFaces(points, [], T, ids('p'));
    expect(outcome.newPersonIds).toHaveLength(3);
  });

  it('leaves uncertain matches unassigned for review', () => {
    // Distance between the two faces is ~0.5: inside the review band.
    const a = vec(1, 0);
    const b = vec(Math.cos(Math.acos(0.5)), Math.sin(Math.acos(0.5)));
    const outcome = clusterFaces(
      [
        { id: 'a', vector: a, confidence: 0.99 },
        { id: 'b', vector: b, confidence: 0.95 },
      ],
      [],
      T,
      ids('p'),
    );
    expect(outcome.newPersonIds).toHaveLength(1);
    expect(outcome.assignments.map((x) => x.faceId)).toEqual(['a']);
    expect(outcome.review).toHaveLength(1);
    expect(outcome.review[0].faceId).toBe('b');
    expect(outcome.review[0].distance).toBeGreaterThan(T.autoMaxDistance);
  });

  it('attaches new faces to an existing manual seed instead of creating a duplicate', () => {
    const seed: ClusterSeed = { personId: 'manual-1', sum: vec(1, 0.1, 0), count: 1 };
    const outcome = clusterFaces(
      [{ id: 'x', vector: vec(1, 0.05, 0), confidence: 0.9 }],
      [seed],
      T,
      ids('p'),
    );
    expect(outcome.newPersonIds).toHaveLength(0);
    expect(outcome.assignments).toEqual([
      expect.objectContaining({ faceId: 'x', personId: 'manual-1', isNewPerson: false }),
    ]);
  });

  it('is deterministic regardless of input order', () => {
    const base: ClusterPoint[] = [
      { id: 'f1', vector: vec(1, 0.01), confidence: 0.9 },
      { id: 'f2', vector: vec(0, 1), confidence: 0.99 },
      { id: 'f3', vector: vec(0.99, 0.02), confidence: 0.8 },
    ];
    const run = (points: ClusterPoint[]) =>
      clusterFaces(points, [], T, ids('p')).assignments
        .map((a) => `${a.faceId}:${a.personId}`)
        .sort();
    expect(run(base)).toEqual(run([...base].reverse()));
  });

  it('does not move or re-assign seed faces', () => {
    const outcome = clusterFaces(
      [{ id: 'only', vector: vec(0, 1), confidence: 0.9 }],
      [{ personId: 'manual-1', sum: vec(1, 0), count: 1 }],
      T,
      ids('p'),
    );
    expect(outcome.assignments.every((a) => a.personId !== 'manual-1')).toBe(true);
    expect(outcome.newPersonIds).toHaveLength(1);
  });
});
