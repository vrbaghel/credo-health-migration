import { useState, useEffect, useCallback } from 'react';
import './App.css';

interface Patient {
  id: string;
  legacy_id: string;
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  sex: string | null;
}

interface Observation {
  id: string;
  legacy_obs_id: string;
  patient_id: string;
  metric_name: string | null;
  value: number | null;
  unit: string | null;
  value_text: string | null;
  recorded_at: string | null;
}

interface MigrateSuccess {
  patients: number;
  observations: number;
}

function capitalize(s: string | null): string {
  if (!s) return '—';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function App() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [migrating, setMigrating] = useState(false);
  const [migrateSuccess, setMigrateSuccess] = useState<MigrateSuccess | null>(null);
  const [migrateError, setMigrateError] = useState<string | null>(null);
  const [loadingPatients, setLoadingPatients] = useState(false);
  const [loadingObs, setLoadingObs] = useState(false);

  const fetchPatients = useCallback(async () => {
    setLoadingPatients(true);
    try {
      const res = await fetch('/api/patients');
      const data: Patient[] = await res.json();
      setPatients(data);
    } finally {
      setLoadingPatients(false);
    }
  }, []);

  useEffect(() => {
    fetchPatients();
  }, [fetchPatients]);

  useEffect(() => {
    if (!selectedPatient) {
      setObservations([]);
      return;
    }
    setLoadingObs(true);
    fetch(`/api/patients/${selectedPatient.id}/observations`)
      .then((r) => r.json())
      .then((data: Observation[]) => setObservations(data))
      .finally(() => setLoadingObs(false));
  }, [selectedPatient]);

  const runMigration = async () => {
    setMigrating(true);
    setMigrateSuccess(null);
    setMigrateError(null);
    try {
      const res = await fetch('/api/migrate', { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        setMigrateSuccess({ patients: data.patients, observations: data.observations });
        await fetchPatients();
        setSelectedPatient(null);
      } else {
        setMigrateError(`Migration failed: ${data.error}`);
      }
    } catch (err) {
      setMigrateError(`Migration error: ${err instanceof Error ? err.message : 'Unknown'}`);
    } finally {
      setMigrating(false);
    }
  };

  const renderMainPanel = () => {
    if (migrating) {
      return (
        <div className="panel-center">
          <div className="spinner" />
          <p className="panel-center-label">Running migration…</p>
        </div>
      );
    }

    if (!selectedPatient) {
      if (migrateSuccess) {
        return (
          <div className="panel-center">
            <div className="migrate-result">
              <p className="migrate-result-title">Migration complete</p>
              <p className="migrate-result-counts">
                {migrateSuccess.patients} patient(s) · {migrateSuccess.observations} observation(s)
              </p>
              <p className="migrate-result-hint">Click on a patient to view their observations.</p>
            </div>
          </div>
        );
      }

      if (migrateError) {
        return (
          <div className="panel-center">
            <p className="migrate-error">{migrateError}</p>
          </div>
        );
      }

      return (
        <div className="panel-center">
          <p className="empty">
            {patients.length === 0
              ? 'No data yet. Run a migration to get started.'
              : 'Select a patient to view their observations.'}
          </p>
        </div>
      );
    }

    return (
      <>
        <h2 className="obs-heading">
          Observations for {selectedPatient.first_name} {selectedPatient.last_name}
          {loadingObs && <span className="loading"> Loading…</span>}
        </h2>
        {observations.length === 0 && !loadingObs && (
          <p className="empty">No observations found.</p>
        )}
        <table className="obs-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Value</th>
              <th>Unit</th>
              <th>Recorded At</th>
            </tr>
          </thead>
          <tbody>
            {observations.map((o) => (
              <tr key={o.id}>
                <td>{o.metric_name ?? '—'}</td>
                <td>{o.value !== null ? o.value : (o.value_text ?? '—')}</td>
                <td>{o.unit ?? '—'}</td>
                <td>{o.recorded_at ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  };

  return (
    <div className="app-layout">
      <header className="app-header">
        <h1>FHIR Migration Viewer</h1>
        <button
          className="migrate-btn"
          onClick={runMigration}
          disabled={migrating}
        >
          {migrating ? 'Migrating…' : 'Run Migration'}
        </button>
      </header>

      <div className="app-body">
        <aside className="sidebar">
          <h2>Patients {loadingPatients && <span className="loading">Loading…</span>}</h2>
          {patients.length === 0 && !loadingPatients && (
            <p className="empty">No patients yet.</p>
          )}
          <ul className="patient-list">
            {patients.map((p) => (
              <li
                key={p.id}
                className={`patient-item${selectedPatient?.id === p.id ? ' selected' : ''}`}
                onClick={() => { setSelectedPatient(p); setMigrateSuccess(null); setMigrateError(null); }}
              >
                <strong>{p.first_name} {p.last_name}</strong>
                <span className="patient-meta">
                  {p.date_of_birth ?? '—'} · <strong>{capitalize(p.sex)}</strong>
                </span>
              </li>
            ))}
          </ul>
        </aside>

        <main className="obs-panel">
          {renderMainPanel()}
        </main>
      </div>
    </div>
  );
}

export default App;
