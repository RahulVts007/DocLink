CREATE TABLE IF NOT EXISTS patients (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  birth_date date,
  gender text,
  address text,
  occupation text,
  emergency_contact_name text,
  emergency_contact_number text,
  primary_physician text,
  insurance_provider text,
  insurance_policy_number text,
  allergies text,
  current_medication text,
  family_medical_history text,
  past_medical_history text,
  identification_type text,
  identification_number text,
  identification_document_path text,
  treatment_consent boolean DEFAULT false,
  disclosure_consent boolean DEFAULT false,
  privacy_consent boolean DEFAULT false,
  stage text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS appointments (
  id uuid PRIMARY KEY,
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  patient_name text NOT NULL,
  patient_email text NOT NULL,
  patient_phone text NOT NULL,
  doctor_name text NOT NULL,
  schedule_at timestamptz NOT NULL,
  reason text NOT NULL,
  note text,
  status text NOT NULL DEFAULT 'pending',
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS doctors (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  specialty text NOT NULL,
  image text,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('patient', 'doctor', 'admin')),
  patient_id uuid UNIQUE REFERENCES patients(id),
  doctor_id uuid UNIQUE REFERENCES doctors(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS login_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS doctor_hours (
  doctor_id uuid NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  weekday integer NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_minute integer NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440 AND start_minute % 30 = 0),
  end_minute integer NOT NULL CHECK (end_minute <= 1440 AND end_minute > start_minute AND end_minute % 30 = 0),
  PRIMARY KEY (doctor_id, weekday)
);

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS doctor_id uuid REFERENCES doctors(id);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS checked_in_at timestamptz;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS consultation_note text;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS prescription text;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id);

-- Only new, linked appointments consume a slot. Legacy data is preserved unchanged.
CREATE UNIQUE INDEX IF NOT EXISTS appointment_doctor_slot ON appointments(doctor_id, schedule_at)
  WHERE doctor_id IS NOT NULL AND status IN ('pending','scheduled','checked_in','in_progress');
CREATE INDEX IF NOT EXISTS appointment_patient_idx ON appointments(patient_id, schedule_at);
CREATE INDEX IF NOT EXISTS appointment_doctor_idx ON appointments(doctor_id, schedule_at);

CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY,
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  original_name text NOT NULL,
  storage_name text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES users(id),
  action text NOT NULL,
  resource_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_logs(created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS one_active_consultation ON appointments(doctor_id)
 WHERE doctor_id IS NOT NULL AND status='in_progress';
CREATE UNIQUE INDEX IF NOT EXISTS appointment_patient_slot ON appointments(patient_id, schedule_at)
 WHERE doctor_id IS NOT NULL AND status IN ('pending','scheduled','checked_in','in_progress');
