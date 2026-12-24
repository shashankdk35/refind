# ReFind Backend API

Node.js serverless API for the RVCE ReFind Lost & Found platform. It uses Vercel Functions and MongoDB Atlas.

## What is included

- Lost and found report creation.
- Public listing and item-detail endpoints (approved reports only).
- A deterministic seven-factor matching engine.
- A hard minimum match threshold of **50%**.
- Match explanations with score breakdowns.
- Pending-by-default reports and admin-only moderation/status endpoints.
- Private verification hints are never returned by public endpoints.
- CORS configuration and request field limits.

## Architecture

```text
backend/
├── api/
│   └── [...path].js       # Vercel serverless API router
├── lib/
│   ├── db.js              # MongoDB connection
│   └── matching.js        # Seven-factor scoring
├── tests/
│   └── matching.test.js
├── .env.example
├── package.json
└── README.md
```

## Configure MongoDB Atlas

1. Create a MongoDB Atlas cluster and database named `refind`.
2. Create a database user and allow network access from Vercel (Atlas network access settings).
3. Copy the MongoDB connection string.
4. In the Vercel backend project, add:
   - `MONGODB_URI`: your Atlas connection string.
   - `MONGODB_DB`: `refind` (optional).
   - `ADMIN_API_KEY`: a long random secret used for moderation endpoints.
   - `CORS_ORIGINS`: comma-separated allowed frontend origins, such as `https://refind-clean.vercel.app,https://refind-sample.vercel.app`.
5. Redeploy the backend project after adding variables.

Do not commit real credentials. The API returns a clear 503 response when `MONGODB_URI` is missing.

## Deploy on Vercel

Import the same GitHub repository as a **new Vercel project** and set **Root Directory** to `backend`. Vercel detects the functions in `api/`. Add the environment variables above and deploy.

The backend's root URL is not a web page. Test the API health route at:

`https://YOUR-BACKEND-DOMAIN.vercel.app/api/health`

A successful response looks like:

```json
{ "ok": true, "service": "refind-api", "database": "connected" }
```

## API routes

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service and database health |
| GET | `/api/items` | List approved items; supports `type`, `category`, `area`, `limit` |
| POST | `/api/items` | Submit a lost/found report (starts as pending) |
| GET | `/api/items/:id` | Get one approved report |
| GET | `/api/matches/:id` | Find opposite-type matches scoring at least 50% |
| PATCH | `/api/items/:id/moderation` | Approve/reject/remove a report (admin key required) |
| PATCH | `/api/items/:id/status` | Update report status (admin key required) |

### Create a report

```bash
curl -X POST https://YOUR-BACKEND-DOMAIN.vercel.app/api/items \
  -H "Content-Type: application/json" \
  -d '{
    "type": "lost",
    "title": "Black calculator",
    "category": "stationery",
    "brand": "Casio",
    "color": "black",
    "description": "Black scientific calculator with a slide cover",
    "identifyingFeatures": "Small scratch near the display",
    "date": "2026-12-24",
    "approxTime": "11:30",
    "zone": "library",
    "area": "Central Library"
  }'
```

New reports remain pending until reviewed. Public list and matching endpoints only use approved reports.

### Moderate a report

```bash
curl -X PATCH https://YOUR-BACKEND-DOMAIN.vercel.app/api/items/REPORT_ID/moderation \
  -H "Content-Type: application/json" \
  -H "x-admin-key: YOUR_ADMIN_API_KEY" \
  -d '{ "moderationStatus": "approved" }'
```

## Matching model

The backend follows ReFind's existing seven-factor score model:

| Factor | Maximum points |
| --- | ---: |
| Category | 20 |
| Item name | 15 |
| Description | 20 |
| Colour and brand | 15 |
| Identifying characteristics | 15 |
| Location proximity | 10 |
| Date/time compatibility | 5 |
| **Total** | **100** |

Only scores of 50% or higher are returned. A match is a suggestion, not proof of ownership. The API deliberately omits private verification hints from public responses.

## Local development and tests

```bash
cd backend
npm install
npm test
npx vercel dev
```

Copy `.env.example` to `.env` and fill in your own local credentials before running the API locally.

## Important integration note

The current ReFind HTML prototype still stores its application state in browser local storage. This backend is now implemented as a separate API service, but the existing frontend has not yet been switched over to call these endpoints. Configure and deploy the API first, then wire the frontend's report/list/match data layer to the API before describing the complete application as full-stack and database-backed.
