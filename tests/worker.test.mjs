import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";

const allowedOrigin = "https://boliyapuronline.github.io";

function createDb() {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return {
        sql,
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() {
          if (this.sql.includes("SELECT 1")) return { ok: 1 };
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          statements.push(this.sql);
          return { meta: { changes: 1 } };
        }
      };
    },
    async batch() {
      return [];
    }
  };
}

function env() {
  return { DB: createDb(), ALLOWED_ORIGIN: allowedOrigin, BOOTSTRAP_TOKEN: "test-only-bootstrap-secret" };
}

test("health endpoint checks the configured database", async () => {
  const response = await worker.fetch(new Request("https://farm-api.test/api/health", {
    headers: { Origin: allowedOrigin }
  }), env());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("CORS permits the Pages origin and rejects other origins", async () => {
  const preflight = await worker.fetch(new Request("https://farm-api.test/api/login", {
    method: "OPTIONS",
    headers: { Origin: allowedOrigin }
  }), env());
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), allowedOrigin);

  const denied = await worker.fetch(new Request("https://farm-api.test/api/login", {
    method: "OPTIONS",
    headers: { Origin: "https://untrusted.example" }
  }), env());
  assert.equal(denied.status, 403);
});

test("private dashboard rejects unauthenticated requests", async () => {
  const response = await worker.fetch(new Request("https://farm-api.test/api/dashboard", {
    headers: { Origin: allowedOrigin }
  }), env());
  assert.equal(response.status, 401);
});

test("invalid setup token cannot create an owner account", async () => {
  const environment = env();
  const response = await worker.fetch(new Request("https://farm-api.test/api/setup", {
    method: "POST",
    headers: { Origin: allowedOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({ setupToken: "wrong", username: "owner", password: "a-very-long-password" })
  }), environment);
  assert.equal(response.status, 403);
  assert.equal(environment.DB.statements.some(sql => sql.includes("INSERT INTO users")), false);
});
