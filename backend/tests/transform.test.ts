import { mapPatient, mapObservation } from '../src/transform';

// ---------------------------------------------------------------------------
// Sample FHIR fixtures
// ---------------------------------------------------------------------------

const fullFhirPatient: Record<string, unknown> = {
  resourceType: 'Patient',
  id: 'pat-001',
  name: [{ family: 'Smith', given: ['John', 'Michael'] }],
  birthDate: '1985-04-12',
  gender: 'male',
};

const minimalFhirPatient: Record<string, unknown> = {
  resourceType: 'Patient',
  id: 'pat-002',
};

const fhirObservationWithQuantity: Record<string, unknown> = {
  resourceType: 'Observation',
  id: 'obs-001',
  code: {
    coding: [{ system: 'http://loinc.org', code: '8867-4', display: 'Heart rate' }],
    text: 'Heart rate',
  },
  valueQuantity: { value: 72, unit: 'beats/min' },
  effectiveDateTime: '2024-01-15T09:30:00Z',
};

const fhirObservationFallbackText: Record<string, unknown> = {
  resourceType: 'Observation',
  id: 'obs-002',
  code: { text: 'Blood Pressure' },
  valueQuantity: { value: 120, unit: 'mmHg' },
  effectiveDateTime: '2024-02-20T08:00:00Z',
};

const fhirObservationNoQuantity: Record<string, unknown> = {
  resourceType: 'Observation',
  id: 'obs-003',
  code: { coding: [{ display: 'Pregnancy status' }] },
};

// ---------------------------------------------------------------------------
// mapPatient
// ---------------------------------------------------------------------------

describe('mapPatient', () => {
  it('flattens a full FHIR Patient into internal schema', () => {
    const result = mapPatient(fullFhirPatient);

    expect(result).toEqual({
      legacy_id: 'pat-001',
      first_name: 'John',
      last_name: 'Smith',
      date_of_birth: '1985-04-12',
      sex: 'male',
    });
  });

  it('does not include a nested `name` property', () => {
    const result = mapPatient(fullFhirPatient);
    expect(result).not.toHaveProperty('name');
  });

  it('returns null for optional fields when FHIR resource is minimal', () => {
    const result = mapPatient(minimalFhirPatient);

    expect(result.legacy_id).toBe('pat-002');
    expect(result.first_name).toBeNull();
    expect(result.last_name).toBeNull();
    expect(result.date_of_birth).toBeNull();
    expect(result.sex).toBeNull();
  });

  it('uses only the first given name when multiple are present', () => {
    const result = mapPatient(fullFhirPatient);
    expect(result.first_name).toBe('John');
  });

  it('handles a patient with no name array gracefully', () => {
    const patient = { id: 'pat-003', birthDate: '1990-07-01', gender: 'female' };
    const result = mapPatient(patient);
    expect(result.first_name).toBeNull();
    expect(result.last_name).toBeNull();
    expect(result.date_of_birth).toBe('1990-07-01');
    expect(result.sex).toBe('female');
  });
});

// ---------------------------------------------------------------------------
// mapObservation
// ---------------------------------------------------------------------------

describe('mapObservation', () => {
  const PATIENT_ID = 'internal-uuid-abc';

  it('maps a full FHIR Observation with coding display to internal schema', () => {
    const result = mapObservation(fhirObservationWithQuantity, PATIENT_ID);

    expect(result).not.toBeNull();
    expect(result).toEqual({
      legacy_obs_id: 'obs-001',
      patient_id: PATIENT_ID,
      metric_name: 'Heart rate',
      value: 72,
      unit: 'beats/min',
      recorded_at: '2024-01-15T09:30:00Z',
    });
  });

  it('does not include a nested `valueQuantity` property', () => {
    const result = mapObservation(fhirObservationWithQuantity, PATIENT_ID);
    expect(result).not.toHaveProperty('valueQuantity');
  });

  it('falls back to code.text when coding[0].display is absent', () => {
    const result = mapObservation(fhirObservationFallbackText, PATIENT_ID);
    expect(result).not.toBeNull();
    expect(result!.metric_name).toBe('Blood Pressure');
  });

  it('returns null when valueQuantity is absent', () => {
    const result = mapObservation(fhirObservationNoQuantity, PATIENT_ID);
    expect(result).toBeNull();
  });

  it('returns null for an empty observation object', () => {
    const result = mapObservation({ id: 'obs-empty' }, PATIENT_ID);
    expect(result).toBeNull();
  });

  it('stores recorded_at as the verbatim effectiveDateTime string', () => {
    const result = mapObservation(fhirObservationWithQuantity, PATIENT_ID);
    expect(result!.recorded_at).toBe('2024-01-15T09:30:00Z');
  });

  it('sets recorded_at to null when effectiveDateTime is absent', () => {
    const obs = { ...fhirObservationWithQuantity };
    delete (obs as Record<string, unknown>).effectiveDateTime;
    const result = mapObservation(obs, PATIENT_ID);
    expect(result!.recorded_at).toBeNull();
  });
});
