/**
 * API integration tests — use an in-memory SQLite database so nothing is
 * written to disk and each Jest worker starts from a clean state.
 *
 * The DB_PATH env var must be set BEFORE any module that imports `db.ts` is
 * loaded. Jest's module registry is reset per file, so setting it here in the
 * module scope (before any imports that trigger `db.ts`) is sufficient.
 */
process.env.DB_PATH = ':memory:';

import request from 'supertest';
import { app } from '../src/server';
import db from '../src/db';

// Mock the migrator so POST /api/migrate tests never make real network calls.
jest.mock('../src/migrator');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Insert a patient row directly and return its generated id. */
function seedPatient(overrides: Partial<{
  id: string;
  legacy_id: string;
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  sex: string | null;
}> = {}) {
  const row = {
    id: 'test-uuid-patient-1',
    legacy_id: 'fhir-patient-001',
    first_name: 'Alice',
    last_name: 'Walker',
    date_of_birth: '1990-03-15',
    sex: 'female',
    ...overrides,
  };

  db.prepare(
    'INSERT INTO patients (id, legacy_id, first_name, last_name, date_of_birth, sex) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(row.id, row.legacy_id, row.first_name, row.last_name, row.date_of_birth, row.sex);

  return row;
}

/** Insert an observation row directly. */
function seedObservation(overrides: Partial<{
  id: string;
  legacy_obs_id: string;
  patient_id: string;
  metric_name: string | null;
  value: number | null;
  unit: string | null;
  recorded_at: string | null;
}> = {}) {
  const row = {
    id: 'test-uuid-obs-1',
    legacy_obs_id: 'fhir-obs-001',
    patient_id: 'test-uuid-patient-1',
    metric_name: 'Heart rate',
    value: 72,
    unit: 'beats/min',
    recorded_at: '2024-01-15T09:30:00Z',
    ...overrides,
  };

  db.prepare(
    'INSERT INTO observations (id, legacy_obs_id, patient_id, metric_name, value, unit, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    row.id,
    row.legacy_obs_id,
    row.patient_id,
    row.metric_name,
    row.value,
    row.unit,
    row.recorded_at,
  );

  return row;
}

// ---------------------------------------------------------------------------
// Clean up between tests
// ---------------------------------------------------------------------------

afterEach(() => {
  db.exec('DELETE FROM observations; DELETE FROM patients;');
});

// ---------------------------------------------------------------------------
// GET /api/patients
// ---------------------------------------------------------------------------

describe('GET /api/patients', () => {
  it('returns an empty array when no patients exist', async () => {
    const res = await request(app).get('/api/patients');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns seeded patients with the internal flat schema', async () => {
    const patient = seedPatient();

    const res = await request(app).get('/api/patients');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);

    const p = res.body[0];
    expect(p.id).toBe(patient.id);
    expect(p.legacy_id).toBe(patient.legacy_id);
    expect(p.first_name).toBe(patient.first_name);
    expect(p.last_name).toBe(patient.last_name);
    expect(p.date_of_birth).toBe(patient.date_of_birth);
    expect(p.sex).toBe(patient.sex);
  });

  it('does not expose a nested `name` property (FHIR shape must be flattened)', async () => {
    seedPatient();

    const res = await request(app).get('/api/patients');
    expect(res.body[0]).not.toHaveProperty('name');
  });

  it('returns multiple patients', async () => {
    seedPatient({ id: 'uuid-1', legacy_id: 'fhir-001' });
    seedPatient({ id: 'uuid-2', legacy_id: 'fhir-002' });

    const res = await request(app).get('/api/patients');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// GET /api/patients/:id/observations
// ---------------------------------------------------------------------------

describe('GET /api/patients/:id/observations', () => {
  it('returns an empty array when the patient has no observations', async () => {
    const patient = seedPatient();

    const res = await request(app).get(`/api/patients/${patient.id}/observations`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns only the requested patient's observations", async () => {
    const patient = seedPatient({ id: 'uuid-A', legacy_id: 'fhir-A' });
    const other = seedPatient({ id: 'uuid-B', legacy_id: 'fhir-B' });
    seedObservation({ id: 'obs-A', legacy_obs_id: 'lobs-A', patient_id: patient.id });
    seedObservation({ id: 'obs-B', legacy_obs_id: 'lobs-B', patient_id: other.id });

    const res = await request(app).get(`/api/patients/${patient.id}/observations`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].patient_id).toBe(patient.id);
  });

  it('returns observations with all expected fields', async () => {
    const patient = seedPatient();
    const obs = seedObservation();

    const res = await request(app).get(`/api/patients/${patient.id}/observations`);
    expect(res.status).toBe(200);
    const o = res.body[0];
    expect(o.id).toBe(obs.id);
    expect(o.legacy_obs_id).toBe(obs.legacy_obs_id);
    expect(o.patient_id).toBe(obs.patient_id);
    expect(o.metric_name).toBe(obs.metric_name);
    expect(o.value).toBe(obs.value);
    expect(o.unit).toBe(obs.unit);
    expect(o.recorded_at).toBe(obs.recorded_at);
  });

  it('returns an empty array for an unknown patient id (no error)', async () => {
    const res = await request(app).get('/api/patients/nonexistent-id/observations');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// POST /api/migrate
// ---------------------------------------------------------------------------

import { runMigration } from '../src/migrator';
const mockRunMigration = runMigration as jest.MockedFunction<typeof runMigration>;

describe('POST /api/migrate', () => {
  afterEach(() => {
    mockRunMigration.mockReset();
  });

  it('returns ok:true with counts when migration succeeds', async () => {
    mockRunMigration.mockResolvedValueOnce({ patients: 3, observations: 7 });

    const res = await request(app).post('/api/migrate');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, patients: 3, observations: 7 });
  });

  it('returns 500 and ok:false when migration throws', async () => {
    mockRunMigration.mockRejectedValueOnce(new Error('FHIR server unreachable'));

    const res = await request(app).post('/api/migrate');
    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);
    expect(res.body.error).toBe('FHIR server unreachable');
  });
});
