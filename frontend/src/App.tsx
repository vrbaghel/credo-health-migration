import { useState, useEffect, useCallback } from 'react';
import './App.css';

interface Patient {
  id: string;
  legacy_id: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  sex: string;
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

function App() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [migrating, setMigrating] = useState(false);
  const [migrateMsg, setMigrateMsg] = useState<string | null>(null);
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
    setMigrateMsg(null);
    try {
      const res = await fetch('/api/migrate', { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        setMigrateMsg(`Migration complete — ${data.patients} patient(s), ${data.observations} observation(s).`);
        await fetchPatients();
        setSelectedPatient(null);
      } else {
        setMigrateMsg(`Migration failed: ${data.error}`);
      }
    } catch (err) {
      setMigrateMsg(`Migration error: ${err instanceof Error ? err.message : 'Unknown'}`);
    } finally {
      setMigrating(false);
    }
  };

  return (
    <div className="app-layout">
      <header className="app-header">
        <h1>Credo Health — FHIR Migration Viewer</h1>
        <button
          className="migrate-btn"
          onClick={runMigration}
          disabled={migrating}
        >
          {migrating ? 'Migrating…' : 'Run Migration'}
        </button>
        {migrateMsg && <span className="migrate-msg">{migrateMsg}</span>}
      </header>

      <div className="app-body">
        <aside className="sidebar">
          <h2>Patients {loadingPatients && <span className="loading">Loading…</span>}</h2>
          {patients.length === 0 && !loadingPatients && (
            <p className="empty">No patients. Run a migration to populate.</p>
          )}
          <ul className="patient-list">
            {patients.map((p) => (
              <li
                key={p.id}
                className={`patient-item${selectedPatient?.id === p.id ? ' selected' : ''}`}
                onClick={() => setSelectedPatient(p)}
              >
                <strong>{p.first_name} {p.last_name}</strong>
                <span className="patient-meta">{p.date_of_birth} · {p.sex}</span>
              </li>
            ))}
          </ul>
        </aside>

        <main className="obs-panel">
          {!selectedPatient ? (
            <p className="empty">Select a patient to view observations.</p>
          ) : (
            <>
              <h2>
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
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
