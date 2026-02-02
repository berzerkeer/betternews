# CLAUDE.md - BetterNews

## Project Overview

BetterNews is a Hacker News-style news aggregation and discussion platform. It features user authentication, post submission (link or text), nested comments, and upvoting. The stack is **Bun + Hono** (backend), **React + TanStack Router** (frontend), **PostgreSQL + DrizzleORM** (database), and **Lucia** (auth).

## Repository Structure

```
betternews/
├── server/                  # Hono API backend (runs on Bun)
│   ├── index.ts             # App entry point, middleware, route mounting
│   ├── context.ts           # Hono context type (user/session)
│   ├── adapter.ts           # DrizzleORM + Lucia adapter setup
│   ├── lucia.ts             # Lucia auth configuration
│   ├── routes/
│   │   ├── auth.ts          # signup, login, logout, user endpoints
│   │   ├── posts.ts         # CRUD, upvote, comment on posts
│   │   └── comments.ts      # Nested replies, upvote comments
│   ├── middleware/
│   │   └── loggedIn.ts      # Auth guard middleware (401 if unauthenticated)
│   ├── db/schemas/
│   │   ├── auth.ts          # user, session tables
│   │   ├── posts.ts         # posts table + relations
│   │   ├── comments.ts      # comments table (self-referential) + relations
│   │   └── upvotes.ts       # post_upvotes, comment_upvotes tables
│   └── lib/utils.ts         # DB utility functions
├── frontend/                # React SPA
│   ├── src/
│   │   ├── main.tsx         # React entry point
│   │   ├── routes/          # TanStack Router file-based routes
│   │   │   ├── __root.tsx   # Root layout with navigation
│   │   │   ├── index.tsx    # Home page (/)
│   │   │   └── about.tsx    # About page (/about)
│   │   ├── app/router/      # Router config + generated route tree
│   │   ├── lib/utils.ts     # cn() helper for Tailwind class merging
│   │   └── styles/globals.css
│   ├── components.json      # shadcn/ui config (new-york style, stone color)
│   ├── vite.config.ts       # Vite + TanStack Router plugin, /api proxy to :3000
│   ├── tailwind.config.js   # Tailwind with dark mode + animations
│   └── eslint.config.js     # ESLint with React, TanStack, a11y, Tailwind plugins
├── shared/
│   └── types.ts             # Shared Zod schemas and TypeScript types
├── docs/                    # Architecture and setup documentation
├── drizzle.config.ts        # DrizzleKit config (PostgreSQL, schemas in server/db/schemas/*)
├── compose.yml              # Docker Compose for PostgreSQL 17
├── package.json             # Root: backend deps + workspace scripts
├── tsconfig.json            # Root TypeScript config (strict mode)
├── eslint.config.js         # Base ESLint config
└── prettier.config.js       # Prettier with sorted imports
```

## Tech Stack

| Layer          | Technology                                          |
|----------------|-----------------------------------------------------|
| Runtime        | Bun                                                 |
| Backend        | Hono                                                |
| Frontend       | React 18, Vite 6                                    |
| Routing        | TanStack Router (file-based)                        |
| Server State   | TanStack React Query                                |
| Database       | PostgreSQL 17 (via Docker Compose)                  |
| ORM            | DrizzleORM                                          |
| Auth           | Lucia (session-based, cookie auth)                  |
| Validation     | Zod (shared schemas in `shared/types.ts`)           |
| Styling        | Tailwind CSS 3 + shadcn/ui (new-york variant)       |
| Linting        | ESLint 9 (flat config) + Prettier                   |

## Commands

### Development

```bash
bun install                  # Install all dependencies
bun run dev                  # Start backend with hot reload (port 3000)
cd frontend && bun run dev   # Start frontend dev server (port 3001)
```

### Database

```bash
# Requires Docker/Orbstack running for PostgreSQL container
docker compose up -d         # Start PostgreSQL
bunx drizzle-kit push        # Push schema to database (creates/migrates tables)
bunx drizzle-kit studio      # Open DrizzleKit visual DB browser
```

### Linting & Formatting

```bash
bun run lint:server          # ESLint server code
bun run lint:frontend        # ESLint frontend code
bun run format:check         # Prettier check
bun run format:write         # Prettier auto-fix
```

### Frontend Build

```bash
cd frontend
bun run typecheck            # TypeScript type checking (tsc --noEmit)
bun run build                # Production build (vite build)
bun run serve                # Preview production build
```

## Architecture Conventions

### API Response Format

All API responses follow this pattern:

```typescript
// Success
{ success: true, message: string, data?: T, pagination?: { page, totalPages } }

// Error
{ success: false, error: string, isFormError?: boolean }
```

### API Routes

All backend routes are prefixed with `/api`. The frontend Vite dev server proxies `/api` requests to `localhost:3000`.

```
POST   /api/auth/signup, /api/auth/login
GET    /api/auth/logout, /api/auth/user

GET    /api/posts              # Supports ?page, ?sort (points|recent), ?author, ?site
POST   /api/posts              # Protected
GET    /api/posts/:id
POST   /api/posts/:id/upvote   # Protected - toggles vote
POST   /api/posts/:id/comment  # Protected
GET    /api/posts/:id/comments # Paginated

POST   /api/comments/:id       # Reply to comment (protected)
POST   /api/comments/:id/upvote
GET    /api/comments/:id/comments
```

### Path Aliases

- **Server/root**: `~/*` -> `./server/*`, `~/shared/*` -> `./shared/*`
- **Frontend**: `~/*` -> `./src/*`, `~/shared/*` -> `../shared/*`

### Import Order (enforced by Prettier)

1. React
2. Hono
3. Drizzle ORM
4. TanStack Router
5. TanStack (other)
6. Third-party modules
7. Shared types (`~/shared/*`)
8. Lib utilities (`~/lib/*`)
9. Hooks (`~/hooks/*`)
10. UI components (`~/components/ui/*`)
11. Components (`~/components/*`)
12. Relative imports

### TypeScript

- Strict mode enabled with `noUnusedLocals`, `noUnusedParameters`, `noPropertyAccessFromIndexSignature`
- `verbatimModuleSyntax` is on — use `import type` for type-only imports
- Zod schemas in `shared/types.ts` are the source of truth for validation

### Frontend Routing

Routes are file-based in `frontend/src/routes/`. Adding a new file auto-generates the route tree via the TanStack Router Vite plugin. The generated file is `frontend/src/app/router/routeTree.gen.ts` — do not edit it manually.

### Database Schema

- Schemas live in `server/db/schemas/` (auth, posts, comments, upvotes)
- After modifying schemas, run `bunx drizzle-kit push` to apply changes
- Comments are self-referential (nested via `parent_comment_id` + `depth` field)
- Upvotes are toggle-based: single endpoint adds or removes the vote

### Auth Flow

- Lucia manages sessions stored in the `session` table
- All requests run through session validation middleware
- Protected routes use `loggedIn` middleware from `server/middleware/loggedIn.ts`
- Session data is available via Hono context (`c.get("user")`, `c.get("session")`)

## Environment Variables

| Variable       | Description                          | Example                                         |
|----------------|--------------------------------------|-------------------------------------------------|
| `DATABASE_URL` | PostgreSQL connection string         | `postgresql://postgres:postgres@localhost:5432/betternews` |

## Testing

No automated testing framework is configured yet. API testing is done manually via Bruno collections.

## Key Files to Read First

1. `server/index.ts` — backend entry point, middleware stack, route mounting
2. `shared/types.ts` — shared Zod schemas and types
3. `server/routes/posts.ts` — main CRUD logic example
4. `frontend/src/routes/__root.tsx` — root layout
5. `frontend/vite.config.ts` — build config and API proxy setup
6. `docs/backend.md` — full backend architecture documentation
