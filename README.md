# Containerized Web Application: Tri Express (Digital Tricycle Booking)

- **Course:** Platform Technologies (BSIT 2A)
- **Group No.:** 4
- **Members:**
  1. CORTEZ, RHODELEAN VILLARUEL
  2. MAGSIPOC, ARJAY BALAES
  3. BALAES, JELYN JANE ESTAÑO
  4. EDRIS, ABDUL HANAN DELA TORRE
  5. CABURAO, CRIZHA MAY BARA

## Description
Tri Express is a tricycle booking web app for Mamburao, Occidental Mindoro, built as a 3-container application using Docker Compose. It is the web version of the JavaFX desktop app *TriExpress v3*.

**Features**
- Sign in, create account, and reset password (passwords are stored hashed with scrypt).
- Book a ride: passenger name, pickup and destination barangay. Fare is ₱15 base + ₱5 per barangay hop.
- Booking uses a database transaction: it assigns an available driver from the pickup barangay, inserts the booking, and marks the driver unavailable.
- View your own bookings, mark them Completed (driver becomes available again), or delete them.
- Live ticker of available drivers per barangay, plus booking stats.
- Driver management: add, edit, delete, and search drivers (30 sample drivers are seeded on first run).
- Profile: edit name and email, change password, and see ride statistics.

**Default login:** `admin@triexpress.com` / `admin123`

## Architecture
| Container | Image / Build | Role | Network |
|-----------|---------------|------|---------|
| frontend | nginx:alpine (custom) | Serves the UI, reverse-proxies `/api` to backend | frontend-net |
| backend | node:20-alpine (custom) | Express REST API (auth, bookings, drivers, profile) | frontend-net, backend-net |
| db | postgres:16-alpine | Stores users, drivers, bookings | backend-net |

- The database is only reachable from the backend (isolated `backend-net`).
- Data persists in the named volume `db_data`.
- Configuration uses environment variables from `.env` (including `SESSION_SECRET`, which you should change).
- Tables and sample data are created automatically by the backend on first start.
- The database has a healthcheck; the backend waits until it is healthy.

## Requirements
Docker Desktop (or Docker and Docker Compose).

## How to Run
Windows (Command Prompt):
```bash
copy .env.example .env
docker compose up -d --build
```
Mac / Linux:
```bash
cp .env.example .env
docker compose up -d --build
```
Then open http://localhost:8080

## Useful Commands
```bash
docker compose ps             # check status
docker compose logs -f        # view logs
docker compose down           # stop containers (data is kept)
docker compose down -v        # stop and delete the data volume
```

## API Endpoints
All endpoints except `/api/health`, `/api/config` and `/api/auth/*` need the header `Authorization: Bearer <token>`.

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | /api/health | Health check |
| GET | /api/config | Barangays and fare settings |
| POST | /api/auth/login | Sign in |
| POST | /api/auth/signup | Create account |
| POST | /api/auth/forgot | Reset password |
| GET / PUT | /api/me | View / edit profile |
| PUT | /api/me/password | Change password |
| GET | /api/me/stats | Ride statistics |
| GET | /api/bookings | List my bookings |
| POST | /api/bookings | Book a ride (transaction) |
| PUT | /api/bookings/:id/complete | Mark completed |
| DELETE | /api/bookings/:id | Delete booking |
| GET | /api/drivers | List drivers |
| GET | /api/drivers/ticker | Available drivers per barangay |
| POST | /api/drivers | Add driver |
| PUT | /api/drivers/:id | Edit driver |
| DELETE | /api/drivers/:id | Delete driver |

## Screenshots
1. `docker compose up -d --build` (all containers Healthy / Started): [add screenshot]
2. The running Tri Express app at http://localhost:8080: [add screenshot]
3. Persistence test (book a ride, `docker compose down`, then `up -d`, the booking is still there): [add screenshot]

## Contributions
| Member | Contribution |
|--------|--------------|
| CORTEZ, RHODELEAN VILLARUEL | Database: in charge sa PostgreSQL, tasks table, at volume para sa data (pagpapaliwanag at demo sa defense) |
| MAGSIPOC, ARJAY BALAES | GitHub repository at upload ng project, Docker Desktop setup (WSL at virtualization), pag-run at pag-test ng containers (kasama ang persistence test), at pag-edit ng README |
| BALAES, JELYN JANE ESTAÑO | Setup at testing: Docker Desktop installation, pag-run at pag-test ng containers |
| EDRIS, ABDUL HANAN DELA TORRE | Presentation: in charge sa slides at script para sa defense |
| CABURAO, CRIZHA MAY BARA | Frontend: in charge sa user interface (HTML, CSS, JavaScript) at Nginx (pagpapaliwanag at demo sa defense) |
