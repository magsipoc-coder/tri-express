const express = require('express');
const crypto = require('crypto');
const { Pool } = require('pg');
const { BARANGAYS, BASE_FARE, FARE_PER_HOP, DRIVERS } = require('./seed');

const app = express();
app.use(express.json());

const pool = new Pool({
  host: process.env.DB_HOST || 'db',
  port: 5432,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// ───────────────────────── Helpers ─────────────────────────
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function signToken(uid) {
  const body = Buffer.from(JSON.stringify({ uid, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function readToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch { return null; }
}

const publicUser = (u) => ({
  userId: u.user_id, firstName: u.first_name, lastName: u.last_name, email: u.email,
});
const driverOut = (d) => ({
  driverId: d.driver_id, fullName: d.full_name, idCardNumber: d.id_card_number,
  plateNumber: d.plate_number, rating: Number(d.rating),
  assignedBarangay: d.assigned_barangay, isAvailable: d.is_available,
});
const bookingOut = (b) => ({
  bookingId: b.booking_id, passengerName: b.passenger_name, pickupPoint: b.pickup_point,
  destination: b.destination, fare: Number(b.fare), status: b.status,
  driverName: b.driver_name, plateNumber: b.plate_number, createdAt: b.created_at,
});

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error. Please try again.' });
});

function calculateFare(pickup, destination) {
  const hops = Math.abs(BARANGAYS.indexOf(pickup) - BARANGAYS.indexOf(destination));
  return BASE_FARE + hops * FARE_PER_HOP;
}

async function requireAuth(req, res, next) {
  const t = readToken((req.headers.authorization || '').replace(/^Bearer /, ''));
  if (!t) return bad(res, 'Please sign in.', 401);
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE user_id = $1', [t.uid]);
    if (!rows.length) return bad(res, 'Please sign in.', 401);
    req.user = rows[0];
    next();
  } catch (e) { console.error(e); bad(res, 'Server error.', 500); }
}

const validId = (v) => /^\d{1,9}$/.test(String(v));

// ───────────────────────── Database ─────────────────────────
async function initDb(retries = 10) {
  for (let i = 0; i < retries; i++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          user_id    SERIAL PRIMARY KEY,
          first_name VARCHAR(100) NOT NULL,
          last_name  VARCHAR(100) NOT NULL,
          email      VARCHAR(150) NOT NULL UNIQUE,
          password   VARCHAR(255) NOT NULL
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS drivers (
          driver_id         SERIAL PRIMARY KEY,
          full_name         VARCHAR(150) NOT NULL,
          id_card_number    VARCHAR(50)  NOT NULL UNIQUE,
          plate_number      VARCHAR(30)  NOT NULL UNIQUE,
          rating            NUMERIC(2,1) NOT NULL DEFAULT 5.0,
          assigned_barangay VARCHAR(100) NOT NULL,
          is_available      BOOLEAN      NOT NULL DEFAULT TRUE
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS bookings (
          booking_id     SERIAL PRIMARY KEY,
          passenger_name VARCHAR(150) NOT NULL,
          pickup_point   VARCHAR(100) NOT NULL,
          destination    VARCHAR(100) NOT NULL,
          fare           NUMERIC(8,2) NOT NULL,
          status         VARCHAR(20)  NOT NULL DEFAULT 'Pending',
          driver_id      INT NOT NULL REFERENCES drivers(driver_id),
          user_id        INT REFERENCES users(user_id) ON DELETE SET NULL,
          created_at     TIMESTAMP NOT NULL DEFAULT NOW()
        )`);

      // Seed default admin + 30 drivers only on a fresh database
      const u = await pool.query('SELECT COUNT(*)::int AS n FROM users');
      if (u.rows[0].n === 0) {
        await pool.query(
          'INSERT INTO users (first_name, last_name, email, password) VALUES ($1,$2,$3,$4)',
          ['Admin', 'User', 'admin@triexpress.com', hashPassword('admin123')]);
      }
      const d = await pool.query('SELECT COUNT(*)::int AS n FROM drivers');
      if (d.rows[0].n === 0) {
        for (const x of DRIVERS) {
          await pool.query(
            `INSERT INTO drivers (full_name, id_card_number, plate_number, rating, assigned_barangay)
             VALUES ($1,$2,$3,$4,$5)`,
            [x.full_name, x.id_card_number, x.plate_number, x.rating, x.assigned_barangay]);
        }
      }
      console.log('Database ready');
      return;
    } catch (err) {
      console.log(`DB not ready (${i + 1}/${retries}): ${err.message}`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  process.exit(1);
}

// ───────────────────────── Public routes ─────────────────────────
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/config', (req, res) =>
  res.json({ barangays: BARANGAYS, baseFare: BASE_FARE, farePerHop: FARE_PER_HOP }));

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = str(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!email || !password) return bad(res, 'Please fill in all fields.');
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (!rows.length || !verifyPassword(password, rows[0].password)) {
    return bad(res, 'Invalid email or password. Please try again.', 401);
  }
  res.json({ token: signToken(rows[0].user_id), user: publicUser(rows[0]) });
}));

app.post('/api/auth/signup', wrap(async (req, res) => {
  const firstName = str(req.body.firstName);
  const lastName = str(req.body.lastName);
  const email = str(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!firstName || !lastName || !email || !password) return bad(res, 'Please fill in all fields.');
  if (!email.includes('@') || !email.includes('.')) return bad(res, 'Please enter a valid email address.');
  if (password.length < 6) return bad(res, 'Password must be at least 6 characters.');
  const exists = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
  if (exists.rows.length) return bad(res, 'Email already registered! Please sign in.', 409);
  const { rows } = await pool.query(
    'INSERT INTO users (first_name, last_name, email, password) VALUES ($1,$2,$3,$4) RETURNING *',
    [firstName, lastName, email, hashPassword(password)]);
  res.status(201).json({ token: signToken(rows[0].user_id), user: publicUser(rows[0]) });
}));

app.post('/api/auth/forgot', wrap(async (req, res) => {
  const email = str(req.body.email).toLowerCase();
  const newPass = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
  const confirm = typeof req.body.confirmPassword === 'string' ? req.body.confirmPassword : '';
  if (!email || !newPass || !confirm) return bad(res, 'Please fill in all fields.');
  if (!email.includes('@')) return bad(res, 'Please enter a valid email address.');
  if (newPass.length < 6) return bad(res, 'New password must be at least 6 characters.');
  if (newPass !== confirm) return bad(res, 'Passwords do not match. Please try again.');
  const r = await pool.query('UPDATE users SET password = $1 WHERE email = $2 RETURNING user_id',
    [hashPassword(newPass), email]);
  if (!r.rows.length) return bad(res, 'No account found with that email address.', 404);
  res.json({ ok: true });
}));

// ───────────────────────── Authenticated routes ─────────────────────────
app.use('/api', requireAuth);

// Profile
app.get('/api/me', (req, res) => res.json(publicUser(req.user)));

app.put('/api/me', wrap(async (req, res) => {
  const firstName = str(req.body.firstName);
  const lastName = str(req.body.lastName);
  const email = str(req.body.email).toLowerCase();
  if (!firstName || !lastName || !email) return bad(res, 'Please fill in all fields.');
  if (!email.includes('@')) return bad(res, 'Please enter a valid email address.');
  const dup = await pool.query('SELECT 1 FROM users WHERE email = $1 AND user_id <> $2',
    [email, req.user.user_id]);
  if (dup.rows.length) return bad(res, 'That email is already used by another account.', 409);
  const { rows } = await pool.query(
    'UPDATE users SET first_name=$1, last_name=$2, email=$3 WHERE user_id=$4 RETURNING *',
    [firstName, lastName, email, req.user.user_id]);
  res.json(publicUser(rows[0]));
}));

app.put('/api/me/password', wrap(async (req, res) => {
  const cur = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
  const next = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
  const confirm = typeof req.body.confirmPassword === 'string' ? req.body.confirmPassword : '';
  if (!cur || !next || !confirm) return bad(res, 'Please fill in all fields.');
  if (!verifyPassword(cur, req.user.password)) return bad(res, 'Current password is incorrect.', 403);
  if (next.length < 6) return bad(res, 'New password must be at least 6 characters.');
  if (next !== confirm) return bad(res, 'Passwords do not match.');
  await pool.query('UPDATE users SET password=$1 WHERE user_id=$2', [hashPassword(next), req.user.user_id]);
  res.json({ ok: true });
}));

app.get('/api/me/stats', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total,
            COALESCE(SUM(CASE WHEN status='Completed' THEN 1 ELSE 0 END),0)::int AS completed,
            COALESCE(SUM(CASE WHEN status='Pending'   THEN 1 ELSE 0 END),0)::int AS pending,
            COALESCE(SUM(fare),0) AS total_spent
     FROM bookings WHERE user_id = $1`, [req.user.user_id]);
  const r = rows[0];
  res.json({ total: r.total, completed: r.completed, pending: r.pending, totalSpent: Number(r.total_spent) });
}));

// Bookings
const BOOKING_SELECT = `
  SELECT b.booking_id, b.passenger_name, b.pickup_point, b.destination, b.fare, b.status,
         b.created_at, d.full_name AS driver_name, d.plate_number
  FROM bookings b JOIN drivers d ON b.driver_id = d.driver_id`;

app.get('/api/bookings', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `${BOOKING_SELECT} WHERE b.user_id = $1 ORDER BY b.booking_id DESC`, [req.user.user_id]);
  res.json(rows.map(bookingOut));
}));

app.post('/api/bookings', wrap(async (req, res) => {
  const passengerName = str(req.body.passengerName);
  const pickup = str(req.body.pickup);
  const destination = str(req.body.destination);
  if (!passengerName) return bad(res, "Please enter the passenger's name.");
  if (!BARANGAYS.includes(pickup)) return bad(res, 'Please select a pickup barangay.');
  if (!BARANGAYS.includes(destination)) return bad(res, 'Please select a destination barangay.');
  if (pickup === destination) return bad(res, 'Pickup and destination cannot be the same barangay.');
  const fare = calculateFare(pickup, destination);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT driver_id, full_name, plate_number FROM drivers
       WHERE assigned_barangay = $1 AND is_available = TRUE
       LIMIT 1 FOR UPDATE SKIP LOCKED`, [pickup]);
    if (!found.rows.length) {
      await client.query('ROLLBACK');
      return bad(res, `No driver is currently available in ${pickup}. Please try again later.`, 409);
    }
    const drv = found.rows[0];
    const ins = await client.query(
      `INSERT INTO bookings (passenger_name, pickup_point, destination, fare, status, driver_id, user_id)
       VALUES ($1,$2,$3,$4,'Pending',$5,$6) RETURNING booking_id`,
      [passengerName, pickup, destination, fare, drv.driver_id, req.user.user_id]);
    await client.query('UPDATE drivers SET is_available = FALSE WHERE driver_id = $1', [drv.driver_id]);
    await client.query('COMMIT');
    res.status(201).json({
      bookingId: ins.rows[0].booking_id, passengerName, pickupPoint: pickup, destination,
      fare, status: 'Pending', driverName: drv.full_name, plateNumber: drv.plate_number,
    });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}));

app.put('/api/bookings/:id/complete', wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Booking not found.', 404);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT driver_id, status FROM bookings WHERE booking_id = $1 AND user_id = $2 FOR UPDATE',
      [req.params.id, req.user.user_id]);
    if (!rows.length) { await client.query('ROLLBACK'); return bad(res, 'Booking not found.', 404); }
    if (rows[0].status === 'Completed') { await client.query('ROLLBACK'); return bad(res, 'Booking is already completed.'); }
    await client.query("UPDATE bookings SET status = 'Completed' WHERE booking_id = $1", [req.params.id]);
    await client.query('UPDATE drivers SET is_available = TRUE WHERE driver_id = $1', [rows[0].driver_id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}));

app.delete('/api/bookings/:id', wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Booking not found.', 404);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT driver_id, status FROM bookings WHERE booking_id = $1 AND user_id = $2 FOR UPDATE',
      [req.params.id, req.user.user_id]);
    if (!rows.length) { await client.query('ROLLBACK'); return bad(res, 'Booking not found.', 404); }
    await client.query('DELETE FROM bookings WHERE booking_id = $1', [req.params.id]);
    // Only a still-pending booking holds its driver; a completed one already freed them.
    if (rows[0].status === 'Pending') {
      await client.query('UPDATE drivers SET is_available = TRUE WHERE driver_id = $1', [rows[0].driver_id]);
    }
    await client.query('COMMIT');
    res.status(204).end();
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}));

// Drivers
app.get('/api/drivers/ticker', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT assigned_barangay, COUNT(*)::int AS cnt FROM drivers
     WHERE is_available = TRUE GROUP BY assigned_barangay`);
  const counts = Object.fromEntries(rows.map((r) => [r.assigned_barangay, r.cnt]));
  res.json(BARANGAYS.filter((b) => counts[b]).map((b) => ({ barangay: b, count: counts[b] })));
}));

app.get('/api/drivers', wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM drivers ORDER BY driver_id');
  res.json(rows.map(driverOut));
}));

function parseDriver(body) {
  const fullName = str(body.fullName);
  const idCardNumber = str(body.idCardNumber);
  const plateNumber = str(body.plateNumber);
  const assignedBarangay = str(body.assignedBarangay);
  const rating = body.rating === '' || body.rating == null ? 5 : Number(body.rating);
  const isAvailable = body.isAvailable !== false;
  if (!fullName || !idCardNumber || !plateNumber || !assignedBarangay) {
    return { error: 'Please fill in all required fields.' };
  }
  if (!BARANGAYS.includes(assignedBarangay)) return { error: 'Please choose a valid barangay.' };
  if (!Number.isFinite(rating)) return { error: 'Rating must be a number (e.g. 4.5).' };
  if (rating < 1 || rating > 5) return { error: 'Rating must be between 1.0 and 5.0.' };
  return { v: [fullName, idCardNumber, plateNumber, Math.round(rating * 10) / 10, assignedBarangay, isAvailable] };
}

const dupMsg = (e) => (e.code === '23505' ? 'ID card number or plate number already exists.' : null);

app.post('/api/drivers', wrap(async (req, res) => {
  const p = parseDriver(req.body);
  if (p.error) return bad(res, p.error);
  try {
    const { rows } = await pool.query(
      `INSERT INTO drivers (full_name, id_card_number, plate_number, rating, assigned_barangay, is_available)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, p.v);
    res.status(201).json(driverOut(rows[0]));
  } catch (e) {
    if (dupMsg(e)) return bad(res, dupMsg(e), 409);
    throw e;
  }
}));

app.put('/api/drivers/:id', wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Driver not found.', 404);
  const p = parseDriver(req.body);
  if (p.error) return bad(res, p.error);
  try {
    const { rows } = await pool.query(
      `UPDATE drivers SET full_name=$1, id_card_number=$2, plate_number=$3, rating=$4,
              assigned_barangay=$5, is_available=$6 WHERE driver_id=$7 RETURNING *`,
      [...p.v, req.params.id]);
    if (!rows.length) return bad(res, 'Driver not found.', 404);
    res.json(driverOut(rows[0]));
  } catch (e) {
    if (dupMsg(e)) return bad(res, dupMsg(e), 409);
    throw e;
  }
}));

app.delete('/api/drivers/:id', wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Driver not found.', 404);
  try {
    const r = await pool.query('DELETE FROM drivers WHERE driver_id = $1', [req.params.id]);
    if (!r.rowCount) return bad(res, 'Driver not found.', 404);
    res.status(204).end();
  } catch (e) {
    if (e.code === '23503') return bad(res, 'This driver has bookings and cannot be deleted.', 409);
    throw e;
  }
}));

app.use('/api', (req, res) => bad(res, 'Not found.', 404));

if (require.main === module) {
  initDb().then(() => {
    app.listen(process.env.PORT || 3000, () => console.log('API running'));
  });
}

module.exports = { app, pool, calculateFare };
