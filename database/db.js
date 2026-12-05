require('dotenv').config();

const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5
});

// Convert "?" placeholders (used throughout the routes) to Postgres "$1, $2, ..."
function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + (++i));
}

function makeApi(runner) {
  return {
    all: async (sql, params = []) => (await runner.query(toPg(sql), params)).rows,
    get: async (sql, params = []) => (await runner.query(toPg(sql), params)).rows[0],
    run: async (sql, params = []) => runner.query(toPg(sql), params)
  };
}

const db = {
  pool,
  ...makeApi(pool),
  exec: (sql) => pool.query(sql),

  async transaction(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(makeApi(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
};

module.exports = db;
