# Task Manager Backend

Express REST API for user authentication and personal task management. It uses PostgreSQL through Prisma, JWT bearer tokens, bcrypt password hashing, and Zod request validation.

## Requirements

- Node.js 22 and npm
- PostgreSQL, local or hosted (the deployment report uses Neon)
- Docker and Docker Compose for container deployment

## Local development

Run these commands from the `backend` directory:

```bash
npm ci
```

Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`; Linux/macOS: `cp .env.example .env`) and set the values for your environment:

| Variable | Purpose | Example or default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://username:password@localhost:5432/taskmanager` |
| `JWT_SECRET` | Secret used to sign tokens | Set a long, random secret |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `PORT` | API listening port | `3001` locally; `4000` in the image |
| `NODE_ENV` | Runtime environment | `development` or `production` |
| `FRONTEND_URL` | Allowed CORS origin | `http://localhost:3000` |

Keep `.env` private and use real credentials only in your environment. Point `DATABASE_URL` to an existing database, then apply the checked-in migrations and generate the client:

```bash
npx prisma migrate deploy
npm run prisma:generate
node --watch index.js
```

The API is available at `http://localhost:3001/api`. For new local schema changes, use `npx prisma migrate dev --name descriptive_name` against a development database and commit the resulting migration. Do not use `migrate dev` as the production deployment command.

The current `npm run dev` and `npm start` scripts reference `src/server.js`, which is absent from this checkout. Use `node --watch index.js` for development or `node index.js` to start the server until those scripts are corrected. The Docker image already starts `index.js`.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check that the API process responds |
| POST | `/api/auth/register` | Register with `name`, `email`, and `password` |
| POST | `/api/auth/login` | Log in with `email` and `password` |
| GET | `/api/tasks` | List the authenticated user's tasks |
| POST | `/api/tasks` | Create a task |
| GET | `/api/tasks/:id` | Get a task |
| PUT | `/api/tasks/:id` | Update a task |
| PATCH | `/api/tasks/:id/toggle` | Toggle pending/completed status |
| DELETE | `/api/tasks/:id` | Delete a task |

Send JSON with `Content-Type: application/json`. Registration and login return a token; send it as `Authorization: Bearer <token>` for every task endpoint. Tasks belong to the authenticated user. Creation accepts `title`, optional `description`, and optional ISO datetime `dueDate`; updates also accept `status` (`PENDING` or `COMPLETED`). The list supports `status` (`all`, `pending`, `completed`), `sortBy` (`createdAt`, `dueDate`, `title`), `sortOrder` (`asc`, `desc`), `page`, and `limit` (maximum 100).

```bash
curl http://localhost:3001/api/health
curl -X POST http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","password":"example-password"}'
```

The health endpoint confirms that Express is responding; it does not check database connectivity.

## Checks and CI

```bash
npm run lint
npm run prisma:validate
npm run build
npm run quality:duplication
npm run quality:unused
```

`build` generates the Prisma client. GitHub Actions runs lint, Prisma validation and generation, JavaScript syntax checks, and the build. Its reusable workflows also run Semgrep, Gitleaks, Trivy, duplication and unused-code checks. On eligible pushes, the registry workflow builds and scans the image before publishing to GHCR with a commit SHA and either `latest` or `develop`. Successful main-branch pushes also publish `production`. Check the workflow results for the status of a particular run.

## Docker

The multi-stage Dockerfile installs dependencies and generates the Prisma client, then runs the production image as the non-root `node` user on port 4000.

```bash
docker build -t task-manager-backend .
docker run --rm --name task-manager-api --env-file .env -e PORT=4000 -p 127.0.0.1:4000:4000 task-manager-backend
```

Use a database address reachable from inside the container: `localhost` inside Docker refers to the container, not the host. The runtime image omits development dependencies, including the Prisma CLI. Apply migrations separately from a controlled environment with dependencies installed and the production `DATABASE_URL` configured; run them once per release, before updating replicas.

## VPS deployment

The deployment report describes a Linux VPS with Nginx on the host, a Next.js frontend, two backend containers, and Neon PostgreSQL:

```text
Browser -> Nginx :80 -> /api/ -> 127.0.0.1:4001 -> backend1 :4000
                              -> 127.0.0.1:4002 -> backend2 :4000
                                                  -> PostgreSQL
                     -> / -> 127.0.0.1:3000 -> frontend :3000
```

Both backend replicas use the same `DATABASE_URL` and `JWT_SECRET`. Set `FRONTEND_URL` to the actual frontend origin when cross-origin requests are used. A same-origin `/api` frontend URL avoids cross-origin requests; Next.js public environment values are embedded at build time. Store deployment secrets outside the image, restrict access to the environment file (for example, `chmod 600 .env`), and never commit credentials.

The report's Compose configuration is on the VPS and is not included in this repository. The following is an illustrative backend excerpt to integrate into that existing configuration, not a complete Compose file:

```yaml
services:
  backend1:
    image: ${BACKEND_IMAGE}
    environment:
      PORT: "4000"
      NODE_ENV: production
      DATABASE_URL: ${DATABASE_URL}
      JWT_SECRET: ${JWT_SECRET}
      FRONTEND_URL: ${FRONTEND_URL}
    ports:
      - "127.0.0.1:4001:4000"
  backend2:
    image: ${BACKEND_IMAGE}
    environment:
      PORT: "4000"
      NODE_ENV: production
      DATABASE_URL: ${DATABASE_URL}
      JWT_SECRET: ${JWT_SECRET}
      FRONTEND_URL: ${FRONTEND_URL}
    ports:
      - "127.0.0.1:4002:4000"
```

Set `BACKEND_IMAGE` to the desired GHCR image and tag in the VPS Compose environment. Configure `JWT_EXPIRES_IN` on both replicas if a lifetime other than the default is needed. The report records GHCR authentication and image pulls; private packages require suitable registry credentials.

An abbreviated Nginx example follows. Merge it with the existing server configuration and retain appropriate forwarded headers and timeouts. The `proxy_pass` without a URI preserves the `/api/` prefix.

```nginx
upstream taskmanager_api {
    least_conn;
    server 127.0.0.1:4001 max_fails=3 fail_timeout=10s;
    server 127.0.0.1:4002 max_fails=3 fail_timeout=10s;
}
server {
    listen 80;
    server_name YOUR_VPS_IP;
    location / { proxy_pass http://127.0.0.1:3000; }
    location /api/ {
        proxy_pass http://taskmanager_api;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }
}
```

Validate and reload Nginx after editing: `sudo nginx -t` then `sudo systemctl reload nginx`. The report verified the proxy and successful `/api/health` responses. Both backend ports were reachable; request distribution between replicas and failover were not conclusively verified. Both replicas share one VPS, so it remains a single point of failure. HTTPS was not verified in the report.

### Release and verification

From the VPS deployment directory (the report used `/opt/taskmanager`), update `BACKEND_IMAGE` to the new tag, apply migrations once from the controlled migration environment, then:

```bash
sudo docker compose config --quiet
sudo docker compose pull backend1 backend2
sudo docker compose up -d --no-deps backend1 backend2
sudo docker compose ps
sudo docker compose logs --tail=50 backend1 backend2
curl -i http://127.0.0.1:4001/api/health
curl -i http://127.0.0.1:4002/api/health
curl -i http://127.0.0.1/api/health
```

Changing source code does not update a deployment pinned to a commit tag: update the image reference first. Keep the previous image reference for rollback. Check registration/login and an authenticated task write/read as well; the report did not establish database persistence end to end. Automatic redeployment was proposed in the report but not verified. The commands above recreate both replicas and do not guarantee zero downtime.

### Monitoring and troubleshooting

The reported monitoring stack uses Node Exporter for host metrics, cAdvisor for container metrics, Prometheus for scraping, and Grafana for dashboards. Prometheus showed all three scrape targets UP; Grafana access and the dashboard import screen were verified, but populated dashboards were not shown. Grafana and Prometheus were accessed through SSH tunnels to VPS loopback ports 3001 and 9090. The report does not establish a definitive working cAdvisor image tag; inspect the deployed configuration before reusing it.

- **Container cannot find `/app/src/server.js`:** inspect the image and logs; the actual entry point is `/app/index.js`. Rebuild and deploy the corrected image.
- **`/health` returns 404:** use `/api/health`; a 404 from Express can still indicate the server is reachable.
- **Database or login errors:** check connectivity and migrations, and confirm both replicas use the same signing secret. Do not print credentials in logs.
- **Image pull fails:** verify the GHCR image name, tag, and registry access. `docker compose config --quiet` validates configuration, not remote image availability.
