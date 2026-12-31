# MEAN Todos

A secure multi-user todo app: **M**ongoDB, **E**xpress, **A**ngular and **N**ode as one application on one origin. Users have their own todos, admins have an admin page, and logins use an httpOnly cookie that the app's JavaScript never sees.

```
├── package.json             npm workspaces: ONE install, ONE lock file, all the scripts
├── .env.production.example  production settings, to copy (the copy is never committed)
├── Dockerfile               the production image (two stages, non-root, health check)
├── .dockerignore            what the image build may see: an allowlist
├── .devcontainer/           a Linux machine with Node and Docker, for GitHub Codespaces
├── scripts/                 smoke.mjs, check-secrets.mjs, check-image.mjs (+ their tests)
├── server/                  Express + Mongoose API
│   ├── app.js  config.js  client.js  server.js  db.js
│   ├── controllers/ middleware/ models/ routes/ schemas/
│   ├── scripts/             make-admin.js, create-indexes.js
│   └── test/                api.test.js, production.test.js
└── client/                  Angular app
    ├── angular.json  proxy.conf.json
    └── src/app/             core/ pages/ admin/
```

## Quick start

Needs Node 22 or later and a MongoDB on `mongodb://127.0.0.1:27017`. From this folder:

```
npm install                  once

npm run dev:api              terminal 1: the API on http://localhost:5100
npm run dev:client           terminal 2: the app on http://localhost:4300   ← open this

npm test                     94 tests: 14 scripts + 57 server + 23 client
```

### Production on your own computer

```
copy .env.production.example .env.production     then fill in JWT_SECRET
npm run build
npm run db:indexes:local
npm run start:local                               http://localhost:8080
npm run smoke -- http://localhost:8080            in a second terminal
```

### In Docker

```
docker network create todos
docker run -d --name mongo --network todos mongo:8
npm run image:build
npm run image:check
docker run --rm --network todos --env-file .env.docker mean-todos node server/scripts/create-indexes.js
docker run -d --name todos --network todos --env-file .env.docker -p 127.0.0.1:8080:8080 mean-todos
npm run smoke -- http://localhost:8080
```

`.env.docker` holds the same settings as `.env.production.example`, with `MONGODB_URI=mongodb://mongo:27017`. Git ignores it.

## Scripts

| Script | What |
|---|---|
| `npm run dev:api` | The API, restarting when you change it (port 5100) |
| `npm run dev:client` | Angular's dev server (port 4300), forwarding `/api` to 5100 |
| `npm run build` | Builds the Angular app into `client/dist/browser` |
| `npm start` | **Production**: API + built app on one port, settings from the environment |
| `npm run start:local` | Production on your computer, settings from `.env.production` |
| `npm test` | Script tests, server tests, then client tests |
| `npm run test:scripts` / `test:server` / `test:client` | One part only |
| `npm run make-admin -- <name>` | Make a user an admin |
| `npm run db:indexes` | Build the database indexes (a deploy step in production) |
| `npm run db:indexes:local` | The same, for `.env.production`'s database |
| `npm run smoke -- <url>` | Check a running copy: headers, pages, login, CSRF, logout |
| `npm run image:build` | Build the production image, `mean-todos` |
| `npm run image:check` | Check the image: non-root, no secrets or tools, health check, size |
| `npm run secrets:staged` | Look for secrets in what's staged (the pre-commit hook runs this) |
| `npm run secrets:history` | Look for secrets in every commit ever made |

## Ports and databases

| What | Port | Database |
|---|---|---|
| The API in development | 5100 | `mean-todos` |
| Angular's dev server | 4300 | |
| Tests | a spare port | `mean-todos-test` (emptied and dropped by the tests) |
| Production (`start:local`) | 8080 | `mean-todos-prod` (from `.env.production`) |

## Production settings

Production refuses to start with settings that are missing or unsafe, and says which one in a single line. Every setting is documented in [.env.production.example](.env.production.example). On a real host, set them in the host's settings, not in a file.

## About "install scripts" warnings

`npm install` lists four packages (`@parcel/watcher`, `esbuild`, `lmdb`, `msgpackr-extract`) whose install scripts npm 11 hasn't run. They only build optional faster versions of themselves. The app was built and tested with them blocked, so there's no need to approve them.

## Working on it

After cloning, turn on the secret check that runs before every commit:

    git config core.hooksPath .githooks

`main` is protected: changes go through a pull request.
