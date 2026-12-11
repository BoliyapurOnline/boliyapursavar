PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'employee')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE auth_attempts (
  login_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE chickens (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  chicken_id TEXT NOT NULL UNIQUE,
  tag_number TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'unknown')),
  breed TEXT NOT NULL,
  date_of_birth TEXT,
  entry_date TEXT NOT NULL,
  current_weight_grams INTEGER CHECK (current_weight_grams IS NULL OR current_weight_grams > 0),
  photo_key TEXT,
  mother_id TEXT REFERENCES chickens(id),
  purchase_price_paisa INTEGER CHECK (purchase_price_paisa IS NULL OR purchase_price_paisa >= 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'sold', 'deceased', 'transferred')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX chickens_status_idx ON chickens(status);
CREATE INDEX chickens_breed_idx ON chickens(breed);
CREATE INDEX chickens_entry_date_idx ON chickens(entry_date);

CREATE TABLE weight_records (
  id TEXT PRIMARY KEY,
  chicken_id TEXT NOT NULL REFERENCES chickens(id),
  weight_grams INTEGER NOT NULL CHECK (weight_grams > 0),
  measured_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX weight_records_chicken_idx ON weight_records(chicken_id, measured_at);

CREATE TABLE health_records (
  id TEXT PRIMARY KEY,
  record_type TEXT NOT NULL CHECK (record_type IN ('vaccination', 'treatment', 'deworming', 'health_check')),
  chicken_id TEXT REFERENCES chickens(id),
  group_name TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  symptoms TEXT NOT NULL DEFAULT '',
  administered_at TEXT NOT NULL,
  ends_at TEXT,
  dose TEXT NOT NULL DEFAULT '',
  administration_method TEXT NOT NULL DEFAULT '',
  batch_number TEXT NOT NULL DEFAULT '',
  next_due_at TEXT,
  veterinarian TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX health_records_due_idx ON health_records(next_due_at);
CREATE INDEX health_records_chicken_idx ON health_records(chicken_id, administered_at);

CREATE TABLE breeding_records (
  id TEXT PRIMARY KEY,
  mother_id TEXT NOT NULL REFERENCES chickens(id),
  breeding_start_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE egg_collections (
  id TEXT PRIMARY KEY,
  mother_id TEXT REFERENCES chickens(id),
  collected_at TEXT NOT NULL,
  egg_count INTEGER NOT NULL CHECK (egg_count > 0),
  condition TEXT NOT NULL DEFAULT '',
  average_weight_grams INTEGER CHECK (average_weight_grams IS NULL OR average_weight_grams > 0),
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX egg_collections_date_idx ON egg_collections(collected_at);

CREATE TABLE incubation_batches (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL UNIQUE,
  started_at TEXT NOT NULL,
  total_eggs INTEGER NOT NULL CHECK (total_eggs > 0),
  mother_id TEXT REFERENCES chickens(id),
  expected_hatch_at TEXT,
  actual_hatch_at TEXT,
  hatched_count INTEGER NOT NULL DEFAULT 0 CHECK (hatched_count >= 0),
  unhatched_count INTEGER NOT NULL DEFAULT 0 CHECK (unhatched_count >= 0),
  chick_deaths INTEGER NOT NULL DEFAULT 0 CHECK (chick_deaths >= 0),
  status TEXT NOT NULL CHECK (status IN ('incubating', 'hatched', 'completed', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (hatched_count + unhatched_count <= total_eggs)
);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('income', 'expense')),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  quantity REAL CHECK (quantity IS NULL OR quantity > 0),
  unit TEXT NOT NULL DEFAULT '',
  unit_price_paisa INTEGER CHECK (unit_price_paisa IS NULL OR unit_price_paisa >= 0),
  total_amount_paisa INTEGER NOT NULL CHECK (total_amount_paisa > 0),
  payment_method TEXT NOT NULL DEFAULT '',
  counterparty TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX transactions_date_idx ON transactions(occurred_at);
CREATE INDEX transactions_category_idx ON transactions(direction, category);

CREATE TABLE inventory_items (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('feed', 'medicine', 'vaccine')),
  batch_number TEXT NOT NULL DEFAULT '',
  purchased_at TEXT,
  expires_at TEXT,
  unit TEXT NOT NULL,
  unit_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paisa >= 0),
  supplier TEXT NOT NULL DEFAULT '',
  storage_instructions TEXT NOT NULL DEFAULT '',
  storage_location TEXT NOT NULL DEFAULT '',
  low_stock_threshold REAL NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE inventory_movements (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  item_id TEXT NOT NULL REFERENCES inventory_items(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('stock_in', 'stock_out')),
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paisa >= 0),
  occurred_at TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX inventory_movements_item_idx ON inventory_movements(item_id, occurred_at);

CREATE TRIGGER inventory_stock_nonnegative
BEFORE INSERT ON inventory_movements
WHEN NEW.movement_type = 'stock_out'
BEGIN
  SELECT CASE WHEN
    COALESCE((SELECT SUM(CASE WHEN movement_type = 'stock_in' THEN quantity ELSE -quantity END)
      FROM inventory_movements WHERE item_id = NEW.item_id), 0) < NEW.quantity
    THEN RAISE(ABORT, 'inventory_stock_nonnegative') END;
END;

CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL UNIQUE,
  activity_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  description TEXT NOT NULL,
  chicken_id TEXT REFERENCES chickens(id),
  group_name TEXT NOT NULL DEFAULT '',
  responsible_person TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX activities_date_idx ON activities(occurred_at);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX audit_logs_created_idx ON audit_logs(created_at);
