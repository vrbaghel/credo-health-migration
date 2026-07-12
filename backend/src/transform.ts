/** Internal representation of a patient row in SQLite. */
export interface MappedPatient {
  legacy_id: string;
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  sex: string | null;
}

/** Internal representation of an observation row in SQLite. */
export interface MappedObservation {
  legacy_obs_id: string;
  patient_id: string;
  metric_name: string | null;
  value: number | null;
  unit: string | null;
  recorded_at: string | null;
}

/**
 * Flattens a FHIR R4 Patient resource into the internal schema.
 * All fields except `legacy_id` are nullable — FHIR does not mandate them.
 */
export function mapPatient(fhirPatient: Record<string, unknown>): MappedPatient {
  // FHIR `name` is an array of HumanName; we take the first entry.
  const name = Array.isArray(fhirPatient.name)
    ? (fhirPatient.name[0] as Record<string, unknown> | undefined)
    : undefined;

  // `given` is an array of strings; only the first element is stored.
  const given = Array.isArray(name?.given) ? (name!.given as string[]) : [];
  const firstName = given[0] ?? null;
  const lastName = typeof name?.family === 'string' ? name.family : null;

  return {
    legacy_id: fhirPatient.id as string,
    first_name: firstName ?? null,
    last_name: lastName,
    date_of_birth: typeof fhirPatient.birthDate === 'string' ? fhirPatient.birthDate : null,
    sex: typeof fhirPatient.gender === 'string' ? fhirPatient.gender : null,
  };
}

/**
 * Flattens a FHIR R4 Observation resource into the internal schema.
 * Returns `null` when `valueQuantity` is absent so the caller can skip
 * non-numeric observations (e.g. coded values, free-text notes).
 */
export function mapObservation(
  fhirObs: Record<string, unknown>,
  patientId: string,
): MappedObservation | null {
  const valueQuantity = fhirObs.valueQuantity as Record<string, unknown> | undefined;
  if (!valueQuantity) return null;

  // Prefer the human-readable `coding[0].display`; fall back to `code.text`.
  const coding = Array.isArray(
    (fhirObs.code as Record<string, unknown> | undefined)?.coding,
  )
    ? ((fhirObs.code as Record<string, unknown>).coding as Record<string, unknown>[])[0]
    : undefined;

  const metricName =
    typeof coding?.display === 'string'
      ? coding.display
      : typeof (fhirObs.code as Record<string, unknown> | undefined)?.text === 'string'
        ? ((fhirObs.code as Record<string, unknown>).text as string)
        : null;

  return {
    legacy_obs_id: fhirObs.id as string,
    patient_id: patientId,
    metric_name: metricName,
    value: typeof valueQuantity.value === 'number' ? valueQuantity.value : null,
    unit: typeof valueQuantity.unit === 'string' ? valueQuantity.unit : null,
    // `effectiveDateTime` is an ISO-8601 string; stored verbatim as TEXT in SQLite.
    recorded_at: typeof fhirObs.effectiveDateTime === 'string' ? fhirObs.effectiveDateTime : null,
  };
}
