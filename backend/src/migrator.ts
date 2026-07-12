import { randomUUID } from 'crypto';
import db from './db';
import fhirClient from './fhirClient';
import { mapObservation, mapPatient } from './transform';

/** Minimal shape of a FHIR search Bundle. */
interface FhirBundle {
  entry?: Array<{ resource: Record<string, unknown> }>;
}

/**
 * Upserts a patient by `legacy_id` (the FHIR resource id) and returns the row's internal `id`.
 * Using `RETURNING id` means re-runs always get back the *existing* UUID 
 * rather than the freshly generated one passed as the first bind value.
 * This keeps observation FK references stable across migrations.
 */
const upsertPatient = db.prepare<
  [string, string, string | null, string | null, string | null, string | null],
  { id: string }
>(`
  INSERT INTO patients (id, legacy_id, first_name, last_name, date_of_birth, sex)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(legacy_id) DO UPDATE SET
    first_name    = excluded.first_name,
    last_name     = excluded.last_name,
    date_of_birth = excluded.date_of_birth,
    sex           = excluded.sex
  RETURNING id
`);

/**
 * Inserts an observation keyed on `legacy_obs_id`.
 * `DO NOTHING` on conflict makes the insert idempotent.
 * Duplicate FHIR Observation ids from repeat migrations are silently dropped.
 */
const insertObservation = db.prepare<
  [string, string, string, string | null, number | null, string | null, string | null]
>(`
  INSERT INTO observations (id, legacy_obs_id, patient_id, metric_name, value, unit, recorded_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(legacy_obs_id) DO NOTHING
`);

/**
 * Pulls up to 20 patients from the HAPI FHIR R4 sandbox, upserts them into
 * SQLite, then fetches and inserts their observations.
 */
export async function runMigration(): Promise<{ patients: number; observations: number }> {
  // `_count` is the FHIR search result parameter that caps entries per Bundle page.
  const patientBundle = await fhirClient.get<FhirBundle>('/Patient?_count=20');
  const patientEntries = patientBundle.data.entry ?? [];

  let patientCount = 0;
  let observationCount = 0;

  for (const entry of patientEntries) {
    const fhirPatient = entry.resource;
    const mapped = mapPatient(fhirPatient);

    // `.get()` executes the `RETURNING id` clause and hands back the stored row.
    const row = upsertPatient.get(
      randomUUID(),
      mapped.legacy_id,
      mapped.first_name,
      mapped.last_name,
      mapped.date_of_birth,
      mapped.sex,
    );

    if (!row) continue;
    // Use the *existing* UUID so observation FKs point at the correct patient row on re-runs.
    const storedPatientId = row.id;
    patientCount++;

    try {
      const obsBundle = await fhirClient.get<FhirBundle>(
        // Search by the FHIR resource id, not the internal UUID.
        `/Observation?subject=Patient/${mapped.legacy_id}&_count=20`,
      );
      const obsEntries = obsBundle.data.entry ?? [];

      for (const obsEntry of obsEntries) {
        // mapObservation returns null for non-numeric observations (no valueQuantity).
        const mappedObs = mapObservation(obsEntry.resource, storedPatientId);
        if (!mappedObs) continue;

        insertObservation.run(
          randomUUID(),
          mappedObs.legacy_obs_id,
          mappedObs.patient_id,
          mappedObs.metric_name,
          mappedObs.value,
          mappedObs.unit,
          mappedObs.recorded_at,
        );
        observationCount++;
      }
    } catch (err) {
      console.error(
        `[migrator] Failed to fetch observations for patient ${mapped.legacy_id}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  return { patients: patientCount, observations: observationCount };
}
