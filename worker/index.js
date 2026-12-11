const SESSION_TTL_SECONDS = 60 * 60 * 8;
const PASSWORD_ITERATIONS = 310000;
const encoder = new TextEncoder();

function response(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers
    }
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== env.ALLOWED_ORIGIN) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-max-age": "600",
    vary: "Origin"
  };
}

function json(request, body, status = 200, extraHeaders = {}) {
  return response(body, status, { ...corsHeaders(request, request.env), ...extraHeaders });
}

function randomId() {
  return crypto.randomUUID();
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: encoder.encode(salt), iterations: PASSWORD_ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, "0")).join("");
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

async function readJson(request) {
  const raw = await request.text();
  if (encoder.encode(raw).byteLength > 32_000) throw new Error("Request body is too large.");
  const data = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Expected a JSON object.");
  return data;
}

function text(value, field, max = 200) {
  if (typeof value !== "string" || value.trim().length > max) throw new Error(`Invalid ${field}.`);
  return value.trim();
}

function isoDate(value, field, optional = false) {
  if (optional && (value === undefined || value === null || value === "")) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Invalid ${field}; use YYYY-MM-DD.`);
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid ${field}; use YYYY-MM-DD.`);
  }
  return value;
}

function positiveNumber(value, field, max = 1_000_000_000) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > max) throw new Error(`Invalid ${field}.`);
  return parsed;
}

function optionalNumber(value, field, max = 1_000_000_000) {
  if (value === undefined || value === null || value === "") return null;
  return positiveNumber(value, field, max);
}

async function findChicken(env, chickenCode) {
  if (!chickenCode) return null;
  return env.DB.prepare("SELECT id, chicken_id, gender FROM chickens WHERE chicken_id = ? OR id = ?")
    .bind(chickenCode, chickenCode).first();
}

async function recordAudit(env, userId, action, entityType, entityId) {
  await env.DB.prepare(
    "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)"
  ).bind(randomId(), userId, action, entityType, entityId).run();
}

async function currentUser(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer ([a-f0-9]{64})$/);
  if (!match) return null;
  const tokenHash = await sha256(match[1]);
  return env.DB.prepare(`
    SELECT users.id, users.username, users.role
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.active = 1
  `).bind(tokenHash, new Date().toISOString()).first();
}

async function requireUser(request, env) {
  const user = await currentUser(request, env);
  return user ? { user } : { response: json(request, { error: "Authentication required." }, 401) };
}

async function audit(env, userId, action, entityType, entityId = "") {
  await env.DB.prepare(
    "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)"
  ).bind(randomId(), userId, action, entityType, entityId).run();
}

async function setup(request, env) {
  if (!env.BOOTSTRAP_TOKEN) return json(request, { error: "Initial setup is not configured." }, 503);
  const body = await readJson(request);
  const setupKey = await sha256(`setup:${request.headers.get("CF-Connecting-IP") || "unknown"}`);
  const setupAttempt = await env.DB.prepare("SELECT failures, locked_until FROM auth_attempts WHERE login_key = ?").bind(setupKey).first();
  if (setupAttempt?.locked_until && Date.parse(setupAttempt.locked_until) > Date.now()) {
    return json(request, { error: "Too many setup attempts. Try again later." }, 429);
  }
  if (!safeEqual(body.setupToken, env.BOOTSTRAP_TOKEN)) {
    const failures = (setupAttempt?.failures || 0) + 1;
    const lockedUntil = failures >= 5 ? new Date(Date.now() + 30 * 60_000).toISOString() : null;
    await env.DB.prepare(`
      INSERT INTO auth_attempts (login_key, failures, locked_until, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(login_key) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until, updated_at = excluded.updated_at
    `).bind(setupKey, failures, lockedUntil, new Date().toISOString()).run();
    return json(request, { error: "Setup is not authorized." }, lockedUntil ? 429 : 403);
  }
  const username = text(body.username, "username", 64).toLowerCase();
  const password = body.password;
  if (typeof password !== "string" || password.length > 256) return json(request, { error: "Invalid password." }, 400);
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(username)) return json(request, { error: "Username must be 3–64 letters, numbers, dots, underscores or hyphens." }, 400);
  if (password.length < 14) return json(request, { error: "Choose a password with at least 14 characters." }, 400);

  const salt = randomToken();
  const created = await env.DB.prepare(`
    INSERT INTO users (id, username, password_salt, password_hash, role)
    SELECT ?, ?, ?, ?, 'owner' WHERE NOT EXISTS (SELECT 1 FROM users)
  `).bind(randomId(), username, salt, await passwordHash(password, salt)).run();
  if (!created.meta.changes) return json(request, { error: "Initial setup has already been completed." }, 409);
  await env.DB.prepare("DELETE FROM auth_attempts WHERE login_key = ?").bind(setupKey).run();
  return json(request, { ok: true, message: "Owner account created. Sign in to continue." }, 201);
}

async function login(request, env) {
  const body = await readJson(request);
  const username = text(body.username, "username", 64).toLowerCase();
  const password = body.password;
  if (typeof password !== "string" || password.length > 256) return json(request, { error: "Invalid username or password." }, 400);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const loginKey = await sha256(`login:${ip}`);
  const attempt = await env.DB.prepare("SELECT failures, locked_until FROM auth_attempts WHERE login_key = ?").bind(loginKey).first();
  if (attempt?.locked_until && Date.parse(attempt.locked_until) > Date.now()) {
    return json(request, { error: "Too many sign-in attempts. Try again later." }, 429);
  }

  const user = await env.DB.prepare(
    "SELECT id, username, password_salt, password_hash, role FROM users WHERE username = ? AND active = 1"
  ).bind(username).first();
  const candidate = user ? await passwordHash(password, user.password_salt) : await passwordHash(password, randomToken());
  if (!user || !safeEqual(candidate, user.password_hash)) {
    const failures = (attempt?.failures || 0) + 1;
    const lockedUntil = failures >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
    await env.DB.prepare(`
      INSERT INTO auth_attempts (login_key, failures, locked_until, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(login_key) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until, updated_at = excluded.updated_at
    `).bind(loginKey, failures, lockedUntil, new Date().toISOString()).run();
    return json(request, { error: "Username or password is incorrect." }, lockedUntil ? 429 : 401);
  }

  await env.DB.prepare("DELETE FROM auth_attempts WHERE login_key = ?").bind(loginKey).run();
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256(token), user.id, expiresAt),
    env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
      .bind(randomId(), user.id, "login", "user", user.id)
  ]);
  return json(request, { token, expiresAt, user: { username: user.username, role: user.role } });
}

async function dashboard(request, env, user) {
  const [chickens, eggs, incubation, transactions, inventory, inventoryTotalsRows, upcoming] = await Promise.all([
    env.DB.prepare(`
      SELECT COUNT(*) AS total,
        COALESCE(SUM(status = 'active'), 0) AS active,
        COALESCE(SUM(status = 'sold'), 0) AS sold,
        COALESCE(SUM(status = 'deceased'), 0) AS deceased,
        COALESCE(SUM(gender = 'male' AND status = 'active'), 0) AS male,
        COALESCE(SUM(gender = 'female' AND status = 'active'), 0) AS female,
        COALESCE(SUM(gender = 'unknown' AND status = 'active'), 0) AS unknown_gender
      FROM chickens
    `).first(),
    env.DB.prepare("SELECT COALESCE(SUM(egg_count), 0) AS count FROM egg_collections").first(),
    env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'incubating' THEN total_eggs ELSE 0 END), 0) AS count, COALESCE(SUM(hatched_count), 0) AS hatched FROM incubation_batches").first(),
    user.role === "employee" ? Promise.resolve({ income: 0, expenses: 0 }) : env.DB.prepare(`
      SELECT COALESCE(SUM(CASE WHEN direction = 'income' THEN total_amount_paisa ELSE 0 END), 0) AS income,
        COALESCE(SUM(CASE WHEN direction = 'expense' THEN total_amount_paisa ELSE 0 END), 0) AS expenses
      FROM transactions
    `).first(),
    env.DB.prepare(`
      SELECT i.id, i.name, i.category, i.unit, i.low_stock_threshold,
        COALESCE(SUM(CASE WHEN m.movement_type = 'stock_in' THEN m.quantity ELSE -m.quantity END), 0) AS quantity
      FROM inventory_items i LEFT JOIN inventory_movements m ON m.item_id = i.id
      GROUP BY i.id HAVING quantity <= i.low_stock_threshold
    `).all(),
    env.DB.prepare(`
      SELECT i.category, i.unit,
        COALESCE(SUM(CASE WHEN m.movement_type = 'stock_in' THEN m.quantity ELSE -m.quantity END), 0) AS quantity
      FROM inventory_items i LEFT JOIN inventory_movements m ON m.item_id = i.id
      WHERE i.category IN ('feed', 'medicine')
        AND (i.category != 'medicine' OR i.expires_at IS NULL OR i.expires_at >= date('now'))
      GROUP BY i.category, i.unit
    `).all(),
    env.DB.prepare(`
      SELECT id, record_type, product_name, next_due_at, chicken_id
      FROM health_records WHERE next_due_at >= ? AND next_due_at <= ?
      ORDER BY next_due_at LIMIT 10
    `).bind(new Date().toISOString().slice(0, 10), new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10)).all()
  ]);
  const month = new Date().toISOString().slice(0, 7);
  const monthly = user.role === "employee" ? { income: 0, expenses: 0 } : await env.DB.prepare(`
    SELECT COALESCE(SUM(CASE WHEN direction = 'income' THEN total_amount_paisa ELSE 0 END), 0) AS income,
      COALESCE(SUM(CASE WHEN direction = 'expense' THEN total_amount_paisa ELSE 0 END), 0) AS expenses
    FROM transactions WHERE substr(occurred_at, 1, 7) = ?
  `).bind(month).first();
  const inventoryTotals = Object.fromEntries(["feed", "medicine"].map(category => [
    category,
    inventoryTotalsRows.results.filter(row => row.category === category).map(row => ({ unit: row.unit, quantity: row.quantity }))
  ]));
  const payload = {
    chickens: chickens || {},
    eggs_collected: eggs.count,
    eggs_incubating: incubation.count,
    chicks_hatched: incubation.hatched,
    inventory: { feed: inventoryTotals.feed || 0, medicine: inventoryTotals.medicine || 0 },
    finances: { ...transactions, monthly_income: monthly.income, monthly_expenses: monthly.expenses, balance: transactions.income - transactions.expenses },
    low_stock: inventory.results,
    upcoming_health: upcoming.results
  };
  if (user.role === "employee") {
    delete payload.finances;
  }
  return payload;
}

async function listChickens(request, env) {
  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") || 50);
  const requestedOffset = Number(url.searchParams.get("offset") || 0);
  if (!Number.isInteger(requestedLimit) || !Number.isInteger(requestedOffset) || requestedOffset < 0) {
    return json(request, { error: "Invalid pagination values." }, 400);
  }
  const limit = Math.min(100, Math.max(1, requestedLimit));
  const offset = requestedOffset;
  const query = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const status = url.searchParams.get("status");
  const gender = url.searchParams.get("gender");
  if (status && !["active", "sold", "deceased", "transferred"].includes(status)) return json(request, { error: "Invalid status filter." }, 400);
  if (gender && !["male", "female", "unknown"].includes(gender)) return json(request, { error: "Invalid gender filter." }, 400);
  const rows = await env.DB.prepare(`
    SELECT id, public_id, chicken_id, tag_number, name, gender, breed, date_of_birth, entry_date,
      current_weight_grams, photo_key, mother_id, status, notes, created_at, updated_at FROM chickens
    WHERE (? = '' OR chicken_id LIKE ? OR tag_number LIKE ? OR name LIKE ?)
      AND (? IS NULL OR status = ?)
      AND (? IS NULL OR gender = ?)
    ORDER BY entry_date DESC, created_at DESC LIMIT ? OFFSET ?
  `).bind(query, `%${query}%`, `%${query}%`, `%${query}%`, status, status, gender, gender, limit, offset).all();
  return json(request, { items: rows.results, limit, offset });
}

async function createChicken(request, env, user) {
  const body = await readJson(request);
  const chickenId = text(body.chickenId, "chicken ID", 64);
  const tagNumber = text(body.tagNumber, "tag number", 64);
  const breed = text(body.breed, "breed", 100);
  const gender = body.gender;
  const status = body.status || "active";
  if (!["male", "female", "unknown"].includes(gender)) return json(request, { error: "Select a valid gender." }, 400);
  if (!["active", "sold", "deceased", "transferred"].includes(status)) return json(request, { error: "Select a valid status." }, 400);
  if (!chickenId || !tagNumber || !breed) return json(request, { error: "Chicken ID, tag number, and breed are required." }, 400);
  const dob = isoDate(body.dateOfBirth, "date of birth", true);
  const entryDate = isoDate(body.entryDate, "entry date");
  if (dob && dob > entryDate) return json(request, { error: "Date of birth cannot be after the farm entry date." }, 400);
  const weight = body.weightGrams == null || body.weightGrams === "" ? null : Number(body.weightGrams);
  if (weight !== null && (!Number.isSafeInteger(weight) || weight < 1 || weight > 100_000)) return json(request, { error: "Weight must be a positive number of grams." }, 400);
  const price = body.purchasePrice == null || body.purchasePrice === "" ? null : Number(body.purchasePrice);
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 100_000_000)) return json(request, { error: "Invalid purchase price." }, 400);
  const motherCode = body.motherId ? text(body.motherId, "mother ID", 64) : null;
  const mother = motherCode ? await env.DB.prepare("SELECT id, gender FROM chickens WHERE chicken_id = ?").bind(motherCode).first() : null;
  if (motherCode && !mother) return json(request, { error: "Mother Chicken ID was not found." }, 400);
  if (mother && mother.gender !== "female") return json(request, { error: "Mother Chicken ID must belong to a female chicken." }, 400);
  const motherId = mother?.id || null;
  const id = randomId();
  const publicId = randomToken();
  try {
    const statements = [env.DB.prepare(`
      INSERT INTO chickens (id, public_id, chicken_id, tag_number, name, gender, breed, date_of_birth, entry_date,
        current_weight_grams, mother_id, purchase_price_paisa, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, publicId, chickenId, tagNumber, text(body.name || "", "name", 100), gender, breed, dob, entryDate,
      weight, motherId, price === null ? null : Math.round(price * 100), status, text(body.notes || "", "notes", 2000))];
    if (weight !== null) {
      statements.push(env.DB.prepare(`
        INSERT INTO weight_records (id, chicken_id, weight_grams, measured_at, notes, created_by)
        VALUES (?, ?, ?, ?, 'Initial registration weight', ?)
      `).bind(randomId(), id, weight, new Date().toISOString().slice(0, 10), user.id));
    }
    statements.push(env.DB.prepare(
      "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)"
    ).bind(randomId(), user.id, "create", "chicken", id));
    await env.DB.batch(statements);
  } catch (error) {
    if (String(error.message).includes("UNIQUE constraint failed")) return json(request, { error: "Chicken ID or tag number already exists." }, 409);
    throw error;
  }
  return json(request, { id, publicId, chickenId, tagNumber }, 201);
}

async function publicChicken(request, env, publicId) {
  if (!/^[a-f0-9]{64}$/.test(publicId)) return json(request, { error: "Public chicken profile was not found." }, 404);
  const chicken = await env.DB.prepare(`
    SELECT public_id, chicken_id, tag_number, name, gender, breed, date_of_birth,
      current_weight_grams, status FROM chickens WHERE public_id = ?
  `).bind(publicId).first();
  if (!chicken) return json(request, { error: "Public chicken profile was not found." }, 404);
  return json(request, { chicken });
}

async function chickenProfile(request, env, user, chickenCode) {
  const chicken = await env.DB.prepare(`
    SELECT c.id, c.public_id, c.chicken_id, c.tag_number, c.name, c.gender, c.breed,
      c.date_of_birth, c.entry_date, c.current_weight_grams, c.photo_key, c.mother_id,
      c.status, c.notes, c.created_at, c.updated_at, m.chicken_id AS mother_chicken_id,
      c.purchase_price_paisa
    FROM chickens c LEFT JOIN chickens m ON m.id = c.mother_id
    WHERE c.chicken_id = ? OR c.id = ?
  `).bind(chickenCode, chickenCode).first();
  if (!chicken) return json(request, { error: "Chicken was not found." }, 404);
  const [weights, health, eggs, children, activities] = await Promise.all([
    env.DB.prepare("SELECT id, weight_grams, measured_at, notes FROM weight_records WHERE chicken_id = ? ORDER BY measured_at DESC LIMIT 100").bind(chicken.id).all(),
    env.DB.prepare("SELECT id, record_type, product_name, reason, symptoms, administered_at, ends_at, dose, administration_method, batch_number, next_due_at, veterinarian, result, notes FROM health_records WHERE chicken_id = ? ORDER BY administered_at DESC LIMIT 100").bind(chicken.id).all(),
    env.DB.prepare("SELECT id, collected_at, egg_count, condition, average_weight_grams, notes FROM egg_collections WHERE mother_id = ? ORDER BY collected_at DESC LIMIT 100").bind(chicken.id).all(),
    env.DB.prepare("SELECT chicken_id, name, gender, breed, date_of_birth, status FROM chickens WHERE mother_id = ? ORDER BY created_at DESC LIMIT 100").bind(chicken.id).all(),
    env.DB.prepare("SELECT id, activity_type, occurred_at, description, responsible_person, notes FROM activities WHERE chicken_id = ? ORDER BY occurred_at DESC LIMIT 100").bind(chicken.id).all()
  ]);
  if (user.role === "employee") delete chicken.purchase_price_paisa;
  return json(request, {
    chicken,
    history: {
      weights: weights.results,
      health: health.results,
      eggCollections: eggs.results,
      children: children.results,
      activities: activities.results
    }
  });
}

async function updateChicken(request, env, user, chickenCode) {
  const chicken = await env.DB.prepare("SELECT * FROM chickens WHERE chicken_id = ? OR id = ?").bind(chickenCode, chickenCode).first();
  if (!chicken) return json(request, { error: "Chicken was not found." }, 404);
  const body = await readJson(request);
  const updates = {};
  if (body.name !== undefined) updates.name = text(body.name, "name", 100);
  if (body.breed !== undefined) updates.breed = text(body.breed, "breed", 100);
  if (body.gender !== undefined) {
    if (!["male", "female", "unknown"].includes(body.gender)) return json(request, { error: "Select a valid gender." }, 400);
    updates.gender = body.gender;
  }
  if (body.status !== undefined) {
    if (!["active", "sold", "deceased", "transferred"].includes(body.status)) return json(request, { error: "Select a valid status." }, 400);
    updates.status = body.status;
  }
  if (body.dateOfBirth !== undefined) updates.date_of_birth = isoDate(body.dateOfBirth, "date of birth", true);
  if (body.notes !== undefined) updates.notes = text(body.notes, "notes", 2000);
  if (!Object.keys(updates).length) return json(request, { error: "No editable chicken fields were provided." }, 400);
  updates.updated_at = new Date().toISOString();
  const assignments = Object.keys(updates).map(key => `${key} = ?`).join(", ");
  await env.DB.batch([
    env.DB.prepare(`UPDATE chickens SET ${assignments} WHERE id = ?`).bind(...Object.values(updates), chicken.id),
    env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
      .bind(randomId(), user.id, "update", "chicken", chicken.id)
  ]);
  return json(request, { id: chicken.id, chickenId: chicken.chicken_id, updated: Object.keys(updates) });
}

async function listTransactions(request, env) {
  const rows = await env.DB.prepare("SELECT * FROM transactions ORDER BY occurred_at DESC, created_at DESC LIMIT 200").all();
  return json(request, { items: rows.results });
}

async function createTransaction(request, env, user) {
  const body = await readJson(request);
  if (!["income", "expense"].includes(body.direction)) return json(request, { error: "Select income or expense." }, 400);
  const category = text(body.category, "category", 80);
  const description = text(body.description, "description", 300);
  if (!category || !description) return json(request, { error: "Category and description are required." }, 400);
  const occurredAt = isoDate(body.date, "date");
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000 || Math.round(amount * 100) < 1) return json(request, { error: "Amount must be greater than zero." }, 400);
  const requestId = text(body.requestId, "request ID", 100);
  const quantity = body.quantity == null || body.quantity === "" ? null : Number(body.quantity);
  const unitPrice = body.unitPrice == null || body.unitPrice === "" ? null : Number(body.unitPrice);
  if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000)) return json(request, { error: "Quantity must be greater than zero and within the supported range." }, 400);
  if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100_000_000)) return json(request, { error: "Invalid unit price." }, 400);
  const id = randomId();
  const transactionId = `TX-${crypto.randomUUID().toUpperCase()}`;
  try {
    await env.DB.batch([
      env.DB.prepare(`
      INSERT INTO transactions (id, transaction_id, request_id, direction, category, description, occurred_at,
        quantity, unit, unit_price_paisa, total_amount_paisa, payment_method, counterparty, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, transactionId, requestId, body.direction, category, description, occurredAt,
      quantity, text(body.unit || "", "unit", 40),
      unitPrice === null ? null : Math.round(unitPrice * 100),
      Math.round(amount * 100), text(body.paymentMethod || "", "payment method", 60),
      text(body.counterparty || "", "customer/supplier", 150), text(body.notes || "", "notes", 2000), user.id),
      env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
        .bind(randomId(), user.id, "create", "transaction", id)
    ]);
  } catch (error) {
    if (String(error.message).includes("UNIQUE constraint failed")) return json(request, { error: "This transaction request has already been recorded." }, 409);
    throw error;
  }
  return json(request, { id, transactionId }, 201);
}

async function listHealth(request, env) {
  const rows = await env.DB.prepare(`
    SELECT h.*, c.chicken_id FROM health_records h
    LEFT JOIN chickens c ON c.id = h.chicken_id
    ORDER BY COALESCE(h.next_due_at, h.administered_at) DESC LIMIT 300
  `).all();
  return json(request, { items: rows.results });
}

async function createHealth(request, env, user) {
  const body = await readJson(request);
  const allowed = ["vaccination", "treatment", "deworming", "health_check"];
  if (!allowed.includes(body.recordType)) return json(request, { error: "Select a valid health record type." }, 400);
  const productName = text(body.productName, "product name", 120);
  if (!productName) return json(request, { error: "Product or activity name is required." }, 400);
  const chicken = await findChicken(env, body.chickenId ? text(body.chickenId, "chicken ID", 64) : null);
  if (body.chickenId && !chicken) return json(request, { error: "Chicken was not found." }, 404);
  const administeredAt = isoDate(body.administeredAt, "record date");
  const endsAt = isoDate(body.endsAt, "end date", true);
  const nextDueAt = isoDate(body.nextDueAt, "next due date", true);
  if (endsAt && endsAt < administeredAt) return json(request, { error: "End date cannot be before the record date." }, 400);
  const id = randomId();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO health_records (id, record_type, chicken_id, group_name, product_name, reason, symptoms,
        administered_at, ends_at, dose, administration_method, batch_number, next_due_at, veterinarian,
        result, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, body.recordType, chicken?.id || null, text(body.groupName || "", "group name", 120),
      productName, text(body.reason || "", "reason", 500), text(body.symptoms || "", "symptoms", 1000),
      administeredAt, endsAt, text(body.dose || "", "dose", 120),
      text(body.administrationMethod || "", "administration method", 120),
      text(body.batchNumber || "", "batch number", 120), nextDueAt,
      text(body.veterinarian || "", "veterinarian", 120), text(body.result || "", "result", 500),
      text(body.notes || "", "notes", 2000), user.id
    ),
    env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
      .bind(randomId(), user.id, "create", "health_record", id)
  ]);
  return json(request, { id }, 201);
}

async function listWeights(request, env) {
  const url = new URL(request.url);
  const chicken = url.searchParams.get("chickenId");
  const rows = chicken
    ? await env.DB.prepare(`
      SELECT w.*, c.chicken_id FROM weight_records w JOIN chickens c ON c.id = w.chicken_id
      WHERE c.chicken_id = ? ORDER BY w.measured_at DESC LIMIT 300
    `).bind(chicken).all()
    : await env.DB.prepare(`
      SELECT w.*, c.chicken_id FROM weight_records w JOIN chickens c ON c.id = w.chicken_id
      ORDER BY w.measured_at DESC LIMIT 300
    `).all();
  return json(request, { items: rows.results });
}

async function createWeight(request, env, user) {
  const body = await readJson(request);
  const chickenCode = text(body.chickenId, "chicken ID", 64);
  const chicken = await findChicken(env, chickenCode);
  if (!chicken) return json(request, { error: "Chicken was not found." }, 404);
  const weight = positiveNumber(body.weightGrams, "weight", 100_000);
  if (!Number.isInteger(weight)) return json(request, { error: "Weight must be entered as whole grams." }, 400);
  const measuredAt = isoDate(body.measuredAt, "measurement date");
  const id = randomId();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO weight_records (id, chicken_id, weight_grams, measured_at, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, chicken.id, weight, measuredAt, text(body.notes || "", "notes", 1000), user.id),
    env.DB.prepare("UPDATE chickens SET current_weight_grams = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
      .bind(weight, chicken.id),
    env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
      .bind(randomId(), user.id, "weight_record", "chicken", chicken.id)
  ]);
  return json(request, { id, chickenId: chicken.chicken_id, weightGrams: weight }, 201);
}

async function listEggCollections(request, env) {
  const rows = await env.DB.prepare(`
    SELECT e.*, c.chicken_id FROM egg_collections e
    LEFT JOIN chickens c ON c.id = e.mother_id
    ORDER BY e.collected_at DESC LIMIT 300
  `).all();
  return json(request, { items: rows.results });
}

async function createEggCollection(request, env, user) {
  const body = await readJson(request);
  const mother = body.motherId ? await findChicken(env, text(body.motherId, "mother ID", 64)) : null;
  if (body.motherId && !mother) return json(request, { error: "Mother chicken was not found." }, 404);
  if (mother && mother.gender !== "female") return json(request, { error: "Egg collection must reference a female chicken." }, 400);
  const eggCount = positiveNumber(body.eggCount, "egg count", 100_000);
  if (!Number.isInteger(eggCount)) return json(request, { error: "Egg count must be a whole number." }, 400);
  const averageWeight = optionalNumber(body.averageWeightGrams, "egg weight", 1000);
  const collectedAt = isoDate(body.collectedAt, "collection date");
  const id = randomId();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO egg_collections (id, mother_id, collected_at, egg_count, condition, average_weight_grams, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, mother?.id || null, collectedAt, eggCount, text(body.condition || "", "egg condition", 100),
      averageWeight, text(body.notes || "", "notes", 2000), user.id),
    env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
      .bind(randomId(), user.id, "create", "egg_collection", id)
  ]);
  return json(request, { id }, 201);
}

async function listIncubation(request, env) {
  const rows = await env.DB.prepare(`
    SELECT b.*, c.chicken_id FROM incubation_batches b LEFT JOIN chickens c ON c.id = b.mother_id
    ORDER BY b.started_at DESC LIMIT 200
  `).all();
  return json(request, { items: rows.results });
}

async function createIncubation(request, env, user) {
  const body = await readJson(request);
  const batchId = text(body.batchId, "incubation batch ID", 64);
  if (!batchId) return json(request, { error: "Batch ID is required." }, 400);
  const startedAt = isoDate(body.startedAt, "start date");
  const expected = isoDate(body.expectedHatchAt, "expected hatch date", true);
  const mother = body.motherId ? await findChicken(env, text(body.motherId, "mother ID", 64)) : null;
  if (body.motherId && !mother) return json(request, { error: "Mother chicken was not found." }, 404);
  if (mother && mother.gender !== "female") return json(request, { error: "Source chicken must be female." }, 400);
  const totalEggs = positiveNumber(body.totalEggs, "egg count", 100_000);
  if (!Number.isInteger(totalEggs)) return json(request, { error: "Egg count must be a whole number." }, 400);
  const status = body.status || "incubating";
  if (!["incubating", "hatched", "completed", "cancelled"].includes(status)) return json(request, { error: "Invalid incubation status." }, 400);
  const hatched = Number(body.hatchedCount || 0);
  const unhatched = Number(body.unhatchedCount || 0);
  const deaths = Number(body.chickDeaths || 0);
  if (![hatched, unhatched, deaths].every(value => Number.isInteger(value) && value >= 0)) return json(request, { error: "Hatching counts must be non-negative whole numbers." }, 400);
  if (hatched + unhatched > totalEggs || deaths > hatched) return json(request, { error: "Hatching counts do not match the total eggs." }, 400);
  const id = randomId();
  try {
    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO incubation_batches (id, batch_id, started_at, total_eggs, mother_id, expected_hatch_at,
          actual_hatch_at, hatched_count, unhatched_count, chick_deaths, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, batchId, startedAt, totalEggs, mother?.id || null, expected,
        isoDate(body.actualHatchAt, "actual hatch date", true), hatched, unhatched, deaths, status, text(body.notes || "", "notes", 2000)),
      env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
        .bind(randomId(), user.id, "create", "incubation_batch", id)
    ]);
  } catch (error) {
    if (String(error.message).includes("UNIQUE constraint failed")) return json(request, { error: "Incubation batch ID already exists." }, 409);
    throw error;
  }
  return json(request, { id, batchId }, 201);
}

async function listInventory(request, env) {
  const rows = await env.DB.prepare(`
    SELECT i.*,
      COALESCE(SUM(CASE WHEN m.movement_type = 'stock_in' THEN m.quantity ELSE -m.quantity END), 0) AS remaining_stock,
      COALESCE(SUM(CASE WHEN m.movement_type = 'stock_in' THEN m.quantity ELSE 0 END), 0) AS total_purchased,
      COALESCE(SUM(CASE WHEN m.movement_type = 'stock_out' THEN m.quantity ELSE 0 END), 0) AS total_used,
      CASE WHEN i.category IN ('medicine', 'vaccine') AND i.expires_at < date('now') THEN 1 ELSE 0 END AS expired
    FROM inventory_items i LEFT JOIN inventory_movements m ON m.item_id = i.id
    GROUP BY i.id ORDER BY i.name
  `).all();
  return json(request, { items: rows.results });
}

async function createInventoryItem(request, env, user) {
  const body = await readJson(request);
  const name = text(body.name, "product name", 120);
  const category = body.category;
  if (!name || !["feed", "medicine", "vaccine"].includes(category)) return json(request, { error: "Name and valid inventory category are required." }, 400);
  const unit = text(body.unit, "unit", 40);
  if (!unit) return json(request, { error: "Inventory unit is required." }, 400);
  const expiresAt = isoDate(body.expiresAt, "expiry date", true);
  const purchaseDate = isoDate(body.purchaseDate, "purchase date", true);
  const unitCost = body.unitCost == null || body.unitCost === "" ? 0 : Number(body.unitCost);
  const threshold = body.lowStockThreshold == null || body.lowStockThreshold === "" ? 0 : Number(body.lowStockThreshold);
  if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 100_000_000) return json(request, { error: "Invalid unit cost." }, 400);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1_000_000_000) return json(request, { error: "Invalid low stock threshold." }, 400);
  const id = randomId();
  const itemId = `${category.toUpperCase()}-${crypto.randomUUID().toUpperCase()}`;
  const initialQuantity = body.initialQuantity == null || body.initialQuantity === "" ? null : Number(body.initialQuantity);
  if (initialQuantity !== null && (!Number.isFinite(initialQuantity) || initialQuantity <= 0 || initialQuantity > 1_000_000_000)) return json(request, { error: "Invalid initial quantity." }, 400);
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO inventory_items (id, item_id, name, category, batch_number, purchased_at, expires_at, unit,
        unit_cost_paisa, supplier, storage_instructions, storage_location, low_stock_threshold, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, itemId, name, category, text(body.batchNumber || "", "batch number", 120),
      purchaseDate, expiresAt, unit, Math.round(unitCost * 100), text(body.supplier || "", "supplier", 150),
      text(body.storageInstructions || "", "storage instructions", 500), text(body.storageLocation || "", "storage location", 120),
      threshold, text(body.notes || "", "notes", 2000)),
    ...(initialQuantity === null ? [] : [env.DB.prepare(`
      INSERT INTO inventory_movements (id, request_id, item_id, movement_type, quantity, unit_cost_paisa, occurred_at, reason, created_by)
      VALUES (?, ?, ?, 'stock_in', ?, ?, ?, 'Opening stock', ?)
    `).bind(randomId(), `opening-${id}`, id, initialQuantity, Math.round(unitCost * 100), purchaseDate || new Date().toISOString().slice(0, 10), user.id)]),
    env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
      .bind(randomId(), user.id, "create", "inventory_item", id)
  ]);
  return json(request, { id, itemId }, 201);
}

async function createInventoryMovement(request, env, user) {
  const body = await readJson(request);
  const itemCode = text(body.itemId, "inventory item ID", 80);
  const item = await env.DB.prepare("SELECT * FROM inventory_items WHERE id = ? OR item_id = ?").bind(itemCode, itemCode).first();
  if (!item) return json(request, { error: "Inventory item was not found." }, 404);
  if (!["stock_in", "stock_out"].includes(body.movementType)) return json(request, { error: "Select stock in or stock out." }, 400);
  const quantity = positiveNumber(body.quantity, "quantity");
  const occurredAt = isoDate(body.occurredAt, "movement date");
  if (body.movementType === "stock_out" && ["medicine", "vaccine"].includes(item.category) && item.expires_at && item.expires_at < new Date().toISOString().slice(0, 10)) {
    return json(request, { error: "Expired medicines or vaccines cannot be issued." }, 400);
  }
  const requestId = text(body.requestId, "request ID", 100);
  const id = randomId();
  const cost = body.unitCost == null || body.unitCost === "" ? item.unit_cost_paisa : Math.round(Number(body.unitCost) * 100);
  if (!Number.isSafeInteger(cost) || cost < 0) return json(request, { error: "Invalid movement unit cost." }, 400);
  try {
    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO inventory_movements (id, request_id, item_id, movement_type, quantity, unit_cost_paisa, occurred_at, reason, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, requestId, item.id, body.movementType, quantity, cost, occurredAt, text(body.reason || "", "reason", 300), user.id),
      env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
        .bind(randomId(), user.id, "stock_movement", "inventory_item", item.id)
    ]);
  } catch (error) {
    if (String(error.message).includes("UNIQUE constraint failed")) return json(request, { error: "This stock movement request was already recorded." }, 409);
    if (String(error.message).includes("CHECK constraint failed") || String(error.message).includes("inventory_stock_nonnegative")) {
      return json(request, { error: "Stock cannot be reduced below zero." }, 409);
    }
    throw error;
  }
  return json(request, { id }, 201);
}

async function listActivities(request, env) {
  const rows = await env.DB.prepare(`
    SELECT a.*, c.chicken_id FROM activities a LEFT JOIN chickens c ON c.id = a.chicken_id
    ORDER BY a.occurred_at DESC LIMIT 300
  `).all();
  return json(request, { items: rows.results });
}

async function createActivity(request, env, user) {
  const body = await readJson(request);
  const activityType = text(body.activityType, "activity type", 80);
  const description = text(body.description, "description", 500);
  const occurredAt = isoDate(body.occurredAt, "activity date");
  if (!activityType || !description) return json(request, { error: "Activity type and description are required." }, 400);
  const chicken = body.chickenId ? await findChicken(env, text(body.chickenId, "chicken ID", 64)) : null;
  if (body.chickenId && !chicken) return json(request, { error: "Chicken was not found." }, 404);
  const id = randomId();
  const activityId = `ACT-${crypto.randomUUID().toUpperCase()}`;
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO activities (id, activity_id, activity_type, occurred_at, description, chicken_id, group_name, responsible_person, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, activityId, activityType, occurredAt, description, chicken?.id || null,
      text(body.groupName || "", "group name", 120), text(body.responsiblePerson || "", "responsible person", 120),
      text(body.notes || "", "notes", 2000), user.id),
    env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
      .bind(randomId(), user.id, "create", "activity", id)
  ]);
  return json(request, { id, activityId }, 201);
}

export default {
  async fetch(request, env) {
    request.env = env;
    const headers = corsHeaders(request, env);
    if (request.method === "OPTIONS") {
      if (!headers["access-control-allow-origin"]) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers });
    }
    if (request.headers.has("Origin") && !headers["access-control-allow-origin"]) {
      return response({ error: "Origin is not allowed." }, 403);
    }
    if (!env.DB) return json(request, { error: "Database binding is unavailable." }, 503);
    const url = new URL(request.url);
    try {
      if (request.method === "GET" && url.pathname === "/api/health") {
        await env.DB.prepare("SELECT 1").first();
        return json(request, { ok: true });
      }
      if (request.method === "POST" && url.pathname === "/api/setup") return await setup(request, env);
      if (request.method === "POST" && url.pathname === "/api/login") return await login(request, env);
      const publicProfileMatch = url.pathname.match(/^\/api\/public\/chickens\/([a-f0-9]{64})$/);
      if (request.method === "GET" && publicProfileMatch) return await publicChicken(request, env, publicProfileMatch[1]);
      if (request.method === "POST" && url.pathname === "/api/logout") {
        const auth = await requireUser(request, env);
        if (auth.response) return auth.response;
        const match = (request.headers.get("Authorization") || "").match(/^Bearer ([a-f0-9]{64})$/);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(match[1])),
          env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)")
            .bind(randomId(), auth.user.id, "logout", "user", auth.user.id)
        ]);
        return json(request, { ok: true });
      }
      const auth = await requireUser(request, env);
      if (auth.response) return auth.response;
      if (request.method === "GET" && url.pathname === "/api/me") return json(request, { user: { username: auth.user.username, role: auth.user.role } });
      if (request.method === "GET" && url.pathname === "/api/dashboard") return json(request, await dashboard(request, env, auth.user));
      if (request.method === "GET" && url.pathname === "/api/chickens") return await listChickens(request, env);
      if (request.method === "POST" && url.pathname === "/api/chickens") return await createChicken(request, env, auth.user);
      const chickenMatch = url.pathname.match(/^\/api\/chickens\/([^/]+)$/);
      if (request.method === "GET" && chickenMatch) return await chickenProfile(request, env, auth.user, chickenMatch[1]);
      if (request.method === "PATCH" && chickenMatch) return await updateChicken(request, env, auth.user, chickenMatch[1]);
      if (request.method === "GET" && url.pathname === "/api/health-records") return await listHealth(request, env);
      if (request.method === "POST" && url.pathname === "/api/health-records") return await createHealth(request, env, auth.user);
      if (request.method === "GET" && url.pathname === "/api/weight-records") return await listWeights(request, env);
      if (request.method === "POST" && url.pathname === "/api/weight-records") return await createWeight(request, env, auth.user);
      if (request.method === "GET" && url.pathname === "/api/egg-collections") return await listEggCollections(request, env);
      if (request.method === "POST" && url.pathname === "/api/egg-collections") return await createEggCollection(request, env, auth.user);
      if (request.method === "GET" && url.pathname === "/api/incubation-batches") return await listIncubation(request, env);
      if (request.method === "POST" && url.pathname === "/api/incubation-batches") return await createIncubation(request, env, auth.user);
      if (request.method === "GET" && url.pathname === "/api/inventory/items") return await listInventory(request, env);
      if (request.method === "POST" && url.pathname === "/api/inventory/items") return await createInventoryItem(request, env, auth.user);
      if (request.method === "POST" && url.pathname === "/api/inventory/movements") return await createInventoryMovement(request, env, auth.user);
      if (request.method === "GET" && url.pathname === "/api/activities") return await listActivities(request, env);
      if (request.method === "POST" && url.pathname === "/api/activities") return await createActivity(request, env, auth.user);
      if (url.pathname === "/api/transactions" && auth.user.role === "employee") return json(request, { error: "You do not have permission to access farm finances." }, 403);
      if (request.method === "GET" && url.pathname === "/api/transactions") return await listTransactions(request, env);
      if (request.method === "POST" && url.pathname === "/api/transactions") return await createTransaction(request, env, auth.user);
      return json(request, { error: "Endpoint not found." }, 404);
    } catch (error) {
      if (error instanceof SyntaxError) return json(request, { error: "Invalid JSON request." }, 400);
      if (error.message.startsWith("Invalid ") || error.message.startsWith("Request body") || error.message.startsWith("Expected ")) {
        return json(request, { error: error.message }, 400);
      }
      console.error("Farm API request failed", { path: url.pathname });
      return json(request, { error: "The request could not be completed." }, 500);
    }
  }
};
