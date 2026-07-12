import express, { type Request, type Response } from 'express';
import db from './db';
import { runMigration } from './migrator';

export const app = express();

app.use(express.json());

app.get('/api/patients', (_req: Request, res: Response) => {
  const patients = db
    .prepare('SELECT id, legacy_id, first_name, last_name, date_of_birth, sex FROM patients')
    .all();
  res.json(patients);
});

app.get('/api/patients/:id/observations', (req: Request, res: Response) => {
  const { id } = req.params;
  const observations = db
    .prepare(
      'SELECT id, legacy_obs_id, patient_id, metric_name, value, unit, value_text, recorded_at FROM observations WHERE patient_id = ?',
    )
    .all(id);
  res.json(observations);
});

app.post('/api/migrate', async (_req: Request, res: Response) => {
  try {
    const result = await runMigration();
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[server] Migration failed:', err instanceof Error ? err.message : err);
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unknown error' });
  }
});
