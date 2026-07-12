## 1. Overall Approach
To ensure resilience and observability across ~50,000 patient records (plus potentially hundreds of thousands of observations), the migration utilizes an idempotent, asynchronous ETL (Extract, Transform, Load) pipeline governed by a task queue (e.g., AWS SQS, Celery, or Temporal).

#### Architecture & Data Flow

```mermaid
  graph TD
      A[HAPI FHIR R4 API] -->|Paginated Fetch| B(Extraction Worker)
      B -->|Rate Limiter / Backoff| A
      B -->|Raw FHIR JSON| C[Transformation Worker]
      C -->|Internal Model JSON| D(Load Worker)
      D -->|Upsert| E[(Internal Service DB)]
      C -.->|Validation Failure| F[(Dead Letter Queue - DLQ)]
      D -.->|Write Failure| F
```

#### Reliability & API Limits
- Pagination: Query the /Patient endpoint using _count=100 and follow the relation: "next" bundle links to page through all 50,000 records without timing out. Observations will be fetched per patient: /Observation?subject=Patient/{id}.

- Rate Limiting & Backoff: Since HAPI FHIR is a public sandbox, it is prone to rate limits or transient errors. HTTP requests will be wrapped in a Retry mechanism using Exponential Backoff with Jitter to gracefully handle HTTP 429 (Too Many Requests) and 5xx errors.

- Observability:

  - Metrics: Track records_fetched, records_transformed, records_loaded, and api_latency using Prometheus/Grafana.

  - Logging: Implement structured JSON logging containing the migration_run_id and the legacy_fhir_id.

  - Dead Letter Queue (DLQ): Any record that fails extraction, transformation, or loading after max retries will be routed to a DLQ for manual inspection.

## Data Mapping
FHIR resources are deeply nested and highly generic. The transformation layer will flatten these into a simplified, purpose-built internal model.

#### Mapping Specification

| Source (FHIR R4) | Target (Internal Model) | Data Type | Notes |
| --- | --- | --- | --- |
| **Patient** | | | |
| `Patient.id` | `legacy_id` | String | Used for deduplication/upserts. |
| `Patient.name[0].given[0]` | `first_name` | String | Fallback to null if missing. |
| `Patient.name[0].family` | `last_name` | String | Fallback to null if missing. |
| `Patient.birthDate` | `date_of_birth` | Date (YYYY-MM-DD) | |
| `Patient.gender` | `sex` | String | Mapped to internal enums (e.g., M, F, O, U). |
| **Observation** | | | |
| `Observation.id` | `legacy_obs_id` | String | |
| `Observation.subject.reference` | `patient_id` | UUID | Mapped via foreign key to the Internal Patient. |
| `Observation.code.coding[0].display` | `metric_name` | String | E.g., "Body weight", "Heart rate". |
| `Observation.valueQuantity.value` | `value` | Float | |
| `Observation.valueQuantity.unit` | `unit` | String | E.g., "kg", "beats/min". |
| `Observation.effectiveDateTime` | `recorded_at` | Timestamp | |


#### Transformation Pseudocode
```
def map_fhir_patient_to_internal(fhir_patient: dict) -> dict:
    try:
        primary_name = fhir_patient.get("name", [{}])[0]
        return {
            "internal_id": generate_uuid(),
            "legacy_id": fhir_patient["id"],
            "first_name": primary_name.get("given", [""])[0],
            "last_name": primary_name.get("family", ""),
            "date_of_birth": fhir_patient.get("birthDate"),
            "sex": map_gender_enum(fhir_patient.get("gender", "unknown"))
        }
    except KeyError as e:
        log.error(f"Missing required field in patient {fhir_patient.get('id')}: {e}")
        raise TransformationError(e)
```

## 3. Validation
Validating data integrity requires checks at three distinct phases:

1. Pre-Flight (Schema Validation): As data leaves the Transformer, it runs against strict internal JSON schemas (e.g., Pydantic models in Python). If a record violates the schema (e.g., string passed where float is expected for an Observation value), it goes straight to the DLQ.

2. In-Flight (Row Counts): Track the total number of IDs fetched from the source pagination vs. the total number of successful Database `INSERT`s.

3. Post-Flight (Reconciliation):
    - Automated Sampling: A script will randomly sample 1% of the migrated records (500 patients + their observations), fetch them from HAPI FHIR, fetch them from internal DB, and perform a deep equality check on the mapped fields.

    - Orphan Check: Ensure no Observations exist in the new database without a corresponding valid internal Patient ID.

## 4. Safety & PHI Handling
A real-world equivalent handling ePHI (Electronic Protected Health Information) requires HIPAA/GDPR-compliant guardrails:

- No Local Persistence: Developers must not download or cache JSON dumps on local machines. The ETL pipeline runs entirely within a secure cloud VPC.

- Encryption: Data is encrypted in transit via TLS 1.2+ for all API calls and at rest via AES-256 in the target database and queues.

- Audit & Masking: Logs must never contain PHI (no names, dates of birth, or clinical values). Logging is restricted strictly to UUIDs, FHIR IDs, and operational metadata.

- Least Privilege: The migration service account will have read-only access to the legacy FHIR server and write-only access to the target database.

## 5. Rollback Strategy
If a critical failure occurs mid-migration (e.g., internal database runs out of connections, mapping logic is found to be fatally flawed), a safe way to abort and reset is needed.

- Idempotency (The First Line of Defense): The Load worker will use Upserts (e.g., `INSERT ON CONFLICT (legacy_id) DO UPDATE`) rather than standard inserts. This means if the pipeline crashes at patient 25,000, the entire migration can be safely restarted from patient 1 without duplicating data.

- Run Checkpointing: The ETL job will maintain a cursor (the last successful FHIR pagination link) in a fast datastore like Redis. Upon resume, it continues from the checkpoint.

- Hard Rollback (Nuclear Option): Every record written to the new internal database will include a `migration_run_id` and a `created_at` timestamp. If the migrated data is fundamentally corrupted, a compensating transaction: `DELETE FROM patients WHERE migration_run_id = 'run_2026_07_11';` is executed.
This wipes the slate clean, leaving existing organic data (if any) untouched, allowing to deploy a fix and start fresh.