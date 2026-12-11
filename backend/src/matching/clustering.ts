/**
 * Pure clustering logic for face grouping. No database or framework access, so
 * it can be unit-tested and reasoned about in isolation.
 *
 * Algorithm: leader clustering against person centroids.
 *   1. Faces are processed from most to least confident (deterministic order).
 *   2. Each face is compared with the centroid of every existing person:
 *      cost is O(faces x persons), never O(faces x faces).
 *   3. Within `autoMaxDistance` -> assigned automatically.
 *   4. Between `autoMaxDistance` and `reviewMaxDistance` -> left unassigned and
 *      flagged for human review. Uncertain matches are never merged silently.
 *   5. Beyond `reviewMaxDistance` -> a new person group is created.
 *   6. Manual seeds (faces an admin placed) are fixed anchors that automatic
 *      clustering can add to, but never moves.
 *
 * Distances are cosine distances (1 - dot product) of L2-normalised vectors,
 * so they lie in [0, 2]. Threshold defaults must be calibrated with the
 * evaluation tooling before production use.
 */

export const EMBEDDING_DIM = 128;

export interface ClusterPoint {
  id: string;
  /** L2-normalised embedding. */
  vector: Float32Array;
  confidence: number;
}

export interface ClusterSeed {
  personId: string;
  /** Sum of the normalised embeddings of the seed's manual faces. */
  sum: Float32Array;
  count: number;
}

export interface ClusterThresholds {
  autoMaxDistance: number;
  reviewMaxDistance: number;
}

export type AssignmentDecision =
  | { kind: 'ASSIGN'; personId: string; distance: number }
  | { kind: 'REVIEW'; nearestPersonId: string; distance: number }
  | { kind: 'NEW' };

export interface ClusterOutcome {
  assignments: Array<{ faceId: string; personId: string; distance: number; isNewPerson: boolean }>;
  review: Array<{ faceId: string; nearestPersonId: string; distance: number }>;
  newPersonIds: string[];
}

export function parseVector(text: string): Float32Array {
  const trimmed = text.trim().replace(/^\[|\]$/g, '');
  const parts = trimmed.length === 0 ? [] : trimmed.split(',');
  const out = new Float32Array(parts.length);
  for (let i = 0; i < parts.length; i += 1) {
    out[i] = Number(parts[i]);
  }
  return out;
}

export function normalizeVector(vector: Float32Array): Float32Array {
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i += 1) sumSquares += vector[i] * vector[i];
  const norm = Math.sqrt(sumSquares);
  const out = new Float32Array(vector.length);
  if (norm === 0 || !Number.isFinite(norm)) return out;
  for (let i = 0; i < vector.length; i += 1) out[i] = vector[i] / norm;
  return out;
}

export function cosineDistance(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return Math.min(2, Math.max(0, 1 - dot));
}

export function validateThresholds(thresholds: ClusterThresholds): void {
  const { autoMaxDistance: auto, reviewMaxDistance: review } = thresholds;
  if (!(auto > 0 && auto < 2 && review > 0 && review < 2)) {
    throw new Error('Clustering thresholds must lie strictly between 0 and 2');
  }
  if (auto > review) {
    throw new Error('autoMaxDistance must not exceed reviewMaxDistance');
  }
}

export function decideAssignment(
  nearest: { personId: string; distance: number } | null,
  thresholds: ClusterThresholds,
): AssignmentDecision {
  if (!nearest) return { kind: 'NEW' };
  if (nearest.distance <= thresholds.autoMaxDistance) {
    return { kind: 'ASSIGN', personId: nearest.personId, distance: nearest.distance };
  }
  if (nearest.distance <= thresholds.reviewMaxDistance) {
    return { kind: 'REVIEW', nearestPersonId: nearest.personId, distance: nearest.distance };
  }
  return { kind: 'NEW' };
}

interface WorkingPerson {
  personId: string;
  sum: Float32Array;
  count: number;
  centroid: Float32Array;
}

function addToPerson(person: WorkingPerson, vector: Float32Array): void {
  for (let i = 0; i < vector.length; i += 1) person.sum[i] += vector[i];
  person.count += 1;
  person.centroid = normalizeVector(person.sum);
}

export function clusterFaces(
  points: ClusterPoint[],
  seeds: ClusterSeed[],
  thresholds: ClusterThresholds,
  createPersonId: () => string,
): ClusterOutcome {
  validateThresholds(thresholds);

  const people: WorkingPerson[] = seeds.map((seed) => ({
    personId: seed.personId,
    sum: Float32Array.from(seed.sum),
    count: seed.count,
    centroid: normalizeVector(seed.sum),
  }));

  const ordered = [...points].sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const outcome: ClusterOutcome = { assignments: [], review: [], newPersonIds: [] };

  for (const point of ordered) {
    let nearest: { personId: string; distance: number } | null = null;
    let nearestIndex = -1;
    for (let i = 0; i < people.length; i += 1) {
      const distance = cosineDistance(point.vector, people[i].centroid);
      if (!nearest || distance < nearest.distance) {
        nearest = { personId: people[i].personId, distance };
        nearestIndex = i;
      }
    }

    const decision = decideAssignment(nearest, thresholds);
    if (decision.kind === 'ASSIGN') {
      addToPerson(people[nearestIndex], point.vector);
      outcome.assignments.push({
        faceId: point.id,
        personId: decision.personId,
        distance: decision.distance,
        isNewPerson: false,
      });
    } else if (decision.kind === 'REVIEW') {
      outcome.review.push({
        faceId: point.id,
        nearestPersonId: decision.nearestPersonId,
        distance: decision.distance,
      });
    } else {
      const personId = createPersonId();
      people.push({
        personId,
        sum: Float32Array.from(point.vector),
        count: 1,
        centroid: normalizeVector(point.vector),
      });
      outcome.newPersonIds.push(personId);
      outcome.assignments.push({ faceId: point.id, personId, distance: 0, isNewPerson: true });
    }
  }

  return outcome;
}
