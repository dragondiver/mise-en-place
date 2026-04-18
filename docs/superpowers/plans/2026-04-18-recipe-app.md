# Rezept-App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a family recipe management app with meal planning, shopping lists, AI recipe generation/scanning, and pantry tracking — deployed on Railway.

**Architecture:** Next.js 15 App Router monolith with Prisma ORM connecting to PostgreSQL. Claude API for recipe generation and scanning. Cloudflare R2 for image storage. next-intl for DE/EN i18n. NextAuth.js for email+password auth with family-based sharing.

**Tech Stack:** Next.js 15, TypeScript, Tailwind CSS, Prisma, PostgreSQL, NextAuth.js, Anthropic SDK, @aws-sdk/client-s3 (R2), next-intl, Zod, Vitest

**Spec:** `docs/superpowers/specs/2026-04-18-recipe-app-design.md`

---

## File Structure

```
recipe-app/
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
├── src/
│   ├── app/
│   │   ├── [locale]/
│   │   │   ├── layout.tsx              # Root layout with NavBar, providers
│   │   │   ├── page.tsx                # Dashboard — recipe card grid
│   │   │   ├── login/page.tsx
│   │   │   ├── register/page.tsx
│   │   │   ├── recipes/
│   │   │   │   ├── [id]/page.tsx       # Recipe detail
│   │   │   │   ├── [id]/edit/page.tsx  # Edit recipe
│   │   │   │   ├── new/page.tsx        # Create recipe
│   │   │   │   └── scan/page.tsx       # Scan recipe from photo
│   │   │   ├── calendar/page.tsx       # Week meal planner
│   │   │   ├── shopping/page.tsx       # Shopping list
│   │   │   ├── pantry/page.tsx         # Pantry management
│   │   │   ├── suggestions/page.tsx    # AI suggestions
│   │   │   └── settings/page.tsx       # Profile, family, language
│   │   └── api/
│   │       ├── auth/[...nextauth]/route.ts
│   │       ├── recipes/route.ts            # GET (list), POST (create)
│   │       ├── recipes/[id]/route.ts       # GET, PUT, DELETE
│   │       ├── recipes/[id]/favorite/route.ts  # POST, DELETE
│   │       ├── calendar/route.ts           # GET, POST, DELETE
│   │       ├── shopping/route.ts           # GET, POST
│   │       ├── shopping/[id]/items/route.ts # PATCH (check items)
│   │       ├── pantry/route.ts             # GET, POST, DELETE
│   │       ├── ai/generate/route.ts        # POST — generate recipe
│   │       ├── ai/scan/route.ts            # POST — scan recipe photo
│   │       ├── ai/suggest/route.ts         # GET — smart suggestions
│   │       ├── upload/route.ts             # POST — get R2 signed URL
│   │       ├── family/route.ts             # GET, POST (create/join)
│   │       └── family/invite/route.ts      # POST — invite member
│   ├── components/
│   │   ├── NavBar.tsx
│   │   ├── RecipeCard.tsx
│   │   ├── RecipeForm.tsx
│   │   ├── IngredientInput.tsx
│   │   ├── InstructionEditor.tsx
│   │   ├── ImageUpload.tsx
│   │   ├── WeekCalendar.tsx
│   │   ├── MealSlot.tsx
│   │   ├── RecipePicker.tsx            # Modal to pick recipe for calendar
│   │   ├── ShoppingListView.tsx
│   │   ├── PantryList.tsx
│   │   ├── SearchBar.tsx
│   │   ├── TagFilter.tsx
│   │   ├── LanguageSwitcher.tsx
│   │   └── ServingsAdjuster.tsx
│   ├── lib/
│   │   ├── prisma.ts                   # Singleton Prisma client
│   │   ├── auth.ts                     # NextAuth config
│   │   ├── auth-helpers.ts             # getSession, requireAuth, requireFamily
│   │   ├── ai.ts                       # Claude API client + prompts
│   │   ├── r2.ts                       # R2 signed URL generation
│   │   ├── shopping.ts                 # Ingredient aggregation logic
│   │   └── validators.ts              # Zod schemas for all API inputs
│   └── i18n/
│       ├── request.ts                  # next-intl request config
│       └── routing.ts                  # Locale routing config
├── messages/
│   ├── de.json
│   └── en.json
├── __tests__/
│   ├── lib/
│   │   ├── shopping.test.ts
│   │   ├── ai.test.ts
│   │   └── validators.test.ts
│   └── api/
│       ├── recipes.test.ts
│       ├── calendar.test.ts
│       └── shopping.test.ts
├── .env.example
├── .gitignore
├── Dockerfile
├── next.config.ts
├── tailwind.config.ts
├── vitest.config.ts
├── package.json
└── tsconfig.json
```

---

## Task 1: Project Scaffolding

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`, `vitest.config.ts`, `.env.example`, `.gitignore`, `Dockerfile`
- Create: `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`

- [ ] **Step 1: Initialize Next.js project**

```bash
cd /Users/florian/Development/railway
npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm
```

Accept defaults. This creates the base Next.js 15 project with TypeScript and Tailwind.

- [ ] **Step 2: Install core dependencies**

```bash
npm install prisma @prisma/client next-auth@beta @auth/prisma-adapter bcryptjs zod next-intl @anthropic-ai/sdk @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
npm install -D vitest @vitejs/plugin-react @testing-library/react @testing-library/jest-dom jsdom @types/bcryptjs
```

- [ ] **Step 3: Create vitest.config.ts**

```typescript
// vitest.config.ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: [],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
```

- [ ] **Step 4: Create .env.example**

```bash
# .env.example
DATABASE_URL="postgresql://user:password@localhost:5432/recipes"
NEXTAUTH_SECRET="generate-a-random-secret-here"
NEXTAUTH_URL="http://localhost:3000"
ANTHROPIC_API_KEY="sk-ant-..."
R2_ACCOUNT_ID=""
R2_ACCESS_KEY_ID=""
R2_SECRET_ACCESS_KEY=""
R2_BUCKET_NAME="recipe-images"
R2_PUBLIC_URL=""
```

- [ ] **Step 5: Create Dockerfile for Railway**

```dockerfile
# Dockerfile
FROM node:20-alpine AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
USER nextjs
EXPOSE 3000
ENV PORT=3000
CMD ["sh", "-c", "npx prisma migrate deploy && node server.js"]
```

- [ ] **Step 6: Update next.config.ts for standalone output**

```typescript
// next.config.ts
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const nextConfig = {
  output: "standalone",
};

export default withNextIntl(nextConfig);
```

- [ ] **Step 7: Update .gitignore — add .superpowers and .env**

Append to existing `.gitignore`:
```
.superpowers/
.env
.env.local
```

- [ ] **Step 8: Add test script to package.json**

Add to `scripts` in `package.json`:
```json
"test": "vitest run",
"test:watch": "vitest"
```

- [ ] **Step 9: Verify project builds and tests run**

```bash
npm run build
npm test
```

Expected: Build succeeds (with default page). Tests run (0 tests found, no failures).

- [ ] **Step 10: Commit**

```bash
git init
git add .
git commit -m "chore: scaffold Next.js project with Tailwind, Vitest, Dockerfile"
```

---

## Task 2: Prisma Schema + Database

**Files:**
- Create: `prisma/schema.prisma`, `src/lib/prisma.ts`

- [ ] **Step 1: Initialize Prisma**

```bash
npx prisma init --datasource-provider postgresql
```

- [ ] **Step 2: Write the full Prisma schema**

```prisma
// prisma/schema.prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Family {
  id        String   @id @default(uuid())
  name      String
  createdAt DateTime @default(now())

  users       User[]
  recipes     Recipe[]
  mealPlans   MealPlan[]
  shoppingLists ShoppingList[]
  pantryItems PantryItem[]
}

model User {
  id           String   @id @default(uuid())
  email        String   @unique
  name         String
  passwordHash String
  locale       String   @default("de")
  createdAt    DateTime @default(now())

  familyId String?
  family   Family? @relation(fields: [familyId], references: [id])

  recipes    Recipe[]
  mealPlans  MealPlan[]
  favorites  UserFavorite[]
  accounts   Account[]
  sessions   Session[]
}

model Account {
  id                String  @id @default(uuid())
  userId            String
  type              String
  provider          String
  providerAccountId String
  refresh_token     String?
  access_token      String?
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String?
  session_state     String?

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([provider, providerAccountId])
}

model Session {
  id           String   @id @default(uuid())
  sessionToken String   @unique
  userId       String
  expires      DateTime
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

enum RecipeSource {
  manual
  ai_generated
  scanned
}

enum Unit {
  g
  kg
  ml
  l
  stueck
  el
  tl
  prise
  bund
  dose
  packung
}

enum MealType {
  breakfast
  lunch
  dinner
  snack
}

model Recipe {
  id          String       @id @default(uuid())
  title       String
  description String?
  servings    Int          @default(4)
  prepTime    Int?         // minutes
  cookTime    Int?         // minutes
  instructions Json        // string[]
  imageUrl    String?
  source      RecipeSource @default(manual)
  language    String       @default("de")
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt

  createdById String
  createdBy   User   @relation(fields: [createdById], references: [id])
  familyId    String
  family      Family @relation(fields: [familyId], references: [id])

  ingredients  RecipeIngredient[]
  tags         RecipeTag[]
  mealPlans    MealPlan[]
  favorites    UserFavorite[]
}

model Tag {
  id   String @id @default(uuid())
  name String @unique

  recipes RecipeTag[]
}

model RecipeTag {
  recipeId String
  tagId    String
  recipe   Recipe @relation(fields: [recipeId], references: [id], onDelete: Cascade)
  tag      Tag    @relation(fields: [tagId], references: [id], onDelete: Cascade)

  @@id([recipeId, tagId])
}

model Ingredient {
  id       String @id @default(uuid())
  name     String @unique
  category String @default("sonstiges")

  recipeIngredients RecipeIngredient[]
  pantryItems       PantryItem[]
  shoppingItems     ShoppingItem[]
}

model RecipeIngredient {
  id           String @id @default(uuid())
  amount       Decimal
  unit         Unit

  recipeId     String
  recipe       Recipe     @relation(fields: [recipeId], references: [id], onDelete: Cascade)
  ingredientId String
  ingredient   Ingredient @relation(fields: [ingredientId], references: [id])

  @@unique([recipeId, ingredientId])
}

model UserFavorite {
  userId   String
  recipeId String
  user     User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  recipe   Recipe @relation(fields: [recipeId], references: [id], onDelete: Cascade)

  @@id([userId, recipeId])
}

model MealPlan {
  id       String   @id @default(uuid())
  date     DateTime @db.Date
  mealType MealType
  servings Int      @default(4)

  recipeId String
  recipe   Recipe @relation(fields: [recipeId], references: [id])
  userId   String
  user     User   @relation(fields: [userId], references: [id])
  familyId String
  family   Family @relation(fields: [familyId], references: [id])

  @@unique([familyId, date, mealType])
}

model ShoppingList {
  id        String   @id @default(uuid())
  name      String
  startDate DateTime @db.Date
  endDate   DateTime @db.Date
  createdAt DateTime @default(now())

  familyId String
  family   Family @relation(fields: [familyId], references: [id])

  items ShoppingItem[]
}

model ShoppingItem {
  id      String  @id @default(uuid())
  amount  Decimal
  unit    Unit
  checked Boolean @default(false)

  shoppingListId String
  shoppingList   ShoppingList @relation(fields: [shoppingListId], references: [id], onDelete: Cascade)
  ingredientId   String
  ingredient     Ingredient   @relation(fields: [ingredientId], references: [id])
}

model PantryItem {
  id     String   @id @default(uuid())
  amount Decimal?
  unit   Unit?

  familyId     String
  family       Family     @relation(fields: [familyId], references: [id])
  ingredientId String
  ingredient   Ingredient @relation(fields: [ingredientId], references: [id])

  @@unique([familyId, ingredientId])
}
```

- [ ] **Step 3: Create Prisma singleton**

```typescript
// src/lib/prisma.ts
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma = globalForPrisma.prisma || new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
```

- [ ] **Step 4: Generate Prisma client and verify**

```bash
npx prisma generate
```

Expected: "✔ Generated Prisma Client"

- [ ] **Step 5: Create and run initial migration**

Requires a running PostgreSQL. Set `DATABASE_URL` in `.env`, then:

```bash
npx prisma migrate dev --name init
```

Expected: Migration applied successfully.

- [ ] **Step 6: Commit**

```bash
git add prisma/ src/lib/prisma.ts
git commit -m "feat: add Prisma schema with all models and initial migration"
```

---

## Task 3: Authentication (NextAuth.js)

**Files:**
- Create: `src/lib/auth.ts`, `src/lib/auth-helpers.ts`, `src/app/api/auth/[...nextauth]/route.ts`
- Create: `src/lib/validators.ts`
- Create: `src/app/[locale]/login/page.tsx`, `src/app/[locale]/register/page.tsx`
- Create: `src/app/api/family/route.ts`

- [ ] **Step 1: Write Zod validators for auth**

```typescript
// src/lib/validators.ts
import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12, "Passwort muss mindestens 12 Zeichen haben"),
});

export const registerSchema = loginSchema.extend({
  name: z.string().min(1).max(100),
  familyName: z.string().min(1).max(100),
});
```

- [ ] **Step 2: Write a test for validators**

```typescript
// __tests__/lib/validators.test.ts
import { describe, it, expect } from "vitest";
import { loginSchema, registerSchema } from "@/lib/validators";

describe("loginSchema", () => {
  it("rejects passwords shorter than 12 characters", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "short",
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid credentials", () => {
    const result = loginSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid email", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "securepassword123",
    });
    expect(result.success).toBe(false);
  });
});

describe("registerSchema", () => {
  it("requires name and familyName", () => {
    const result = registerSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid registration data", () => {
    const result = registerSchema.safeParse({
      email: "test@example.com",
      password: "securepassword123",
      name: "Max",
      familyName: "Mustermann Familie",
    });
    expect(result.success).toBe(true);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

```bash
npm test -- __tests__/lib/validators.test.ts
```

Expected: FAIL — validators not yet exported correctly (module may not resolve).

- [ ] **Step 4: Verify validators pass**

Fix any import issues, then run:

```bash
npm test -- __tests__/lib/validators.test.ts
```

Expected: All 5 tests PASS.

- [ ] **Step 5: Configure NextAuth**

```typescript
// src/lib/auth.ts
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcryptjs from "bcryptjs";
import { prisma } from "./prisma";
import { loginSchema } from "./validators";

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      async authorize(credentials) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
        });
        if (!user) return null;

        const valid = await bcryptjs.compare(
          parsed.data.password,
          user.passwordHash
        );
        if (!valid) return null;

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        const dbUser = await prisma.user.findUnique({
          where: { id: user.id! },
          select: { familyId: true, locale: true },
        });
        token.familyId = dbUser?.familyId;
        token.locale = dbUser?.locale;
      }
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.sub!;
      session.user.familyId = token.familyId as string;
      session.user.locale = token.locale as string;
      return session;
    },
  },
});
```

- [ ] **Step 6: Create auth helpers**

```typescript
// src/lib/auth-helpers.ts
import { auth } from "./auth";
import { NextResponse } from "next/server";

export async function requireAuth() {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }
  return session.user as {
    id: string;
    email: string;
    name: string;
    familyId: string;
    locale: string;
  };
}

export async function requireFamily() {
  const user = await requireAuth();
  if (!user.familyId) {
    throw new Error("No family");
  }
  return user;
}

export function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}
```

- [ ] **Step 7: Create NextAuth route handler**

```typescript
// src/app/api/auth/[...nextauth]/route.ts
import { handlers } from "@/lib/auth";

export const { GET, POST } = handlers;
```

- [ ] **Step 8: Extend NextAuth types**

```typescript
// src/types/next-auth.d.ts
import "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name: string;
      familyId: string;
      locale: string;
    };
  }
}
```

- [ ] **Step 9: Create registration API route**

```typescript
// src/app/api/auth/register/route.ts
import { NextRequest, NextResponse } from "next/server";
import bcryptjs from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { registerSchema } from "@/lib/validators";

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const existing = await prisma.user.findUnique({
    where: { email: parsed.data.email },
  });
  if (existing) {
    return NextResponse.json(
      { error: "Email already registered" },
      { status: 409 }
    );
  }

  const passwordHash = await bcryptjs.hash(parsed.data.password, 12);

  const family = await prisma.family.create({
    data: { name: parsed.data.familyName },
  });

  const user = await prisma.user.create({
    data: {
      email: parsed.data.email,
      name: parsed.data.name,
      passwordHash,
      familyId: family.id,
    },
  });

  return NextResponse.json(
    { id: user.id, email: user.email },
    { status: 201 }
  );
}
```

- [ ] **Step 10: Create login page**

```tsx
// src/app/[locale]/login/page.tsx
"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const formData = new FormData(e.currentTarget);
    const result = await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirect: false,
    });
    setLoading(false);
    if (result?.error) {
      setError("Ungültige Anmeldedaten");
    } else {
      router.push("/");
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <form
        onSubmit={handleSubmit}
        className="bg-white p-8 rounded-xl shadow-md w-full max-w-md space-y-4"
      >
        <h1 className="text-2xl font-bold text-center">Anmelden</h1>
        {error && (
          <p className="text-red-500 text-sm text-center">{error}</p>
        )}
        <input
          name="email"
          type="email"
          placeholder="Email"
          required
          className="w-full border rounded-lg px-4 py-2"
        />
        <input
          name="password"
          type="password"
          placeholder="Passwort"
          required
          minLength={12}
          className="w-full border rounded-lg px-4 py-2"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-indigo-600 text-white py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {loading ? "..." : "Anmelden"}
        </button>
        <p className="text-center text-sm text-gray-500">
          Noch kein Konto?{" "}
          <Link href="/register" className="text-indigo-600 hover:underline">
            Registrieren
          </Link>
        </p>
      </form>
    </div>
  );
}
```

- [ ] **Step 11: Create registration page**

```tsx
// src/app/[locale]/register/page.tsx
"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function RegisterPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const formData = new FormData(e.currentTarget);
    const body = {
      email: formData.get("email"),
      password: formData.get("password"),
      name: formData.get("name"),
      familyName: formData.get("familyName"),
    };

    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json();
      setError(typeof data.error === "string" ? data.error : "Fehler bei der Registrierung");
      setLoading(false);
      return;
    }

    await signIn("credentials", {
      email: body.email,
      password: body.password,
      redirect: false,
    });
    router.push("/");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <form
        onSubmit={handleSubmit}
        className="bg-white p-8 rounded-xl shadow-md w-full max-w-md space-y-4"
      >
        <h1 className="text-2xl font-bold text-center">Registrieren</h1>
        {error && (
          <p className="text-red-500 text-sm text-center">{error}</p>
        )}
        <input
          name="name"
          type="text"
          placeholder="Dein Name"
          required
          className="w-full border rounded-lg px-4 py-2"
        />
        <input
          name="familyName"
          type="text"
          placeholder="Familien-Name"
          required
          className="w-full border rounded-lg px-4 py-2"
        />
        <input
          name="email"
          type="email"
          placeholder="Email"
          required
          className="w-full border rounded-lg px-4 py-2"
        />
        <input
          name="password"
          type="password"
          placeholder="Passwort (min. 12 Zeichen)"
          required
          minLength={12}
          className="w-full border rounded-lg px-4 py-2"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-indigo-600 text-white py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {loading ? "..." : "Registrieren"}
        </button>
        <p className="text-center text-sm text-gray-500">
          Schon ein Konto?{" "}
          <Link href="/login" className="text-indigo-600 hover:underline">
            Anmelden
          </Link>
        </p>
      </form>
    </div>
  );
}
```

- [ ] **Step 12: Add auth middleware**

```typescript
// src/middleware.ts
import { auth } from "@/lib/auth";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { NextRequest } from "next/server";

const intlMiddleware = createIntlMiddleware(routing);

const publicPaths = ["/login", "/register", "/api/auth"];

export default async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow public paths and API auth
  const isPublic = publicPaths.some(
    (p) => pathname.includes(p) || pathname.startsWith("/api/auth")
  );

  if (!isPublic) {
    const session = await auth();
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      return Response.redirect(loginUrl);
    }
  }

  return intlMiddleware(request);
}

export const config = {
  matcher: ["/((?!_next|favicon.ico|api/auth).*)"],
};
```

- [ ] **Step 13: Verify auth flow manually**

```bash
npm run dev
```

Visit `http://localhost:3000` — should redirect to `/login`. Register a new account, then login. Verify redirect to dashboard.

- [ ] **Step 14: Commit**

```bash
git add .
git commit -m "feat: add NextAuth with credentials provider, registration, login pages"
```

---

## Task 4: i18n Setup (next-intl)

**Files:**
- Create: `src/i18n/routing.ts`, `src/i18n/request.ts`
- Create: `messages/de.json`, `messages/en.json`
- Modify: `src/middleware.ts` (already created in Task 3)

- [ ] **Step 1: Create i18n routing config**

```typescript
// src/i18n/routing.ts
import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["de", "en"],
  defaultLocale: "de",
});
```

- [ ] **Step 2: Create i18n request config**

```typescript
// src/i18n/request.ts
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  let locale = await requestLocale;
  if (!locale || !routing.locales.includes(locale as "de" | "en")) {
    locale = routing.defaultLocale;
  }

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
```

- [ ] **Step 3: Create German message file**

```json
// messages/de.json
{
  "nav": {
    "recipes": "Rezepte",
    "calendar": "Kalender",
    "shopping": "Einkaufsliste",
    "pantry": "Vorrat",
    "suggestions": "Vorschläge",
    "settings": "Einstellungen",
    "logout": "Abmelden"
  },
  "dashboard": {
    "title": "Meine Rezepte",
    "search": "Rezepte suchen...",
    "addRecipe": "Neues Rezept",
    "scanRecipe": "Rezept scannen",
    "aiSuggestion": "KI-Vorschlag",
    "noRecipes": "Noch keine Rezepte vorhanden",
    "favorites": "Favoriten"
  },
  "recipe": {
    "servings": "Portionen",
    "prepTime": "Vorbereitung",
    "cookTime": "Kochzeit",
    "minutes": "Min.",
    "ingredients": "Zutaten",
    "instructions": "Zubereitung",
    "step": "Schritt",
    "edit": "Bearbeiten",
    "delete": "Löschen",
    "addToCalendar": "Zum Kalender",
    "save": "Speichern",
    "cancel": "Abbrechen",
    "title": "Titel",
    "description": "Beschreibung",
    "tags": "Tags",
    "source": "Quelle",
    "manual": "Manuell",
    "ai_generated": "KI-generiert",
    "scanned": "Gescannt"
  },
  "calendar": {
    "title": "Wochenplan",
    "breakfast": "Frühstück",
    "lunch": "Mittagessen",
    "dinner": "Abendessen",
    "snack": "Snack",
    "addMeal": "Mahlzeit hinzufügen",
    "prevWeek": "Vorherige Woche",
    "nextWeek": "Nächste Woche"
  },
  "shopping": {
    "title": "Einkaufsliste",
    "generate": "Aus Kalender generieren",
    "from": "Von",
    "to": "Bis",
    "addItem": "Artikel hinzufügen",
    "checked": "Erledigt",
    "remaining": "Noch zu kaufen"
  },
  "pantry": {
    "title": "Vorrat",
    "addItem": "Zutat hinzufügen",
    "empty": "Keine Vorräte eingetragen"
  },
  "suggestions": {
    "title": "Rezeptvorschläge",
    "fromCollection": "Aus deiner Sammlung",
    "generateNew": "Neues Rezept generieren",
    "cuisine": "Küche",
    "preferences": "Vorlieben",
    "generate": "Generieren",
    "save": "Rezept speichern",
    "discard": "Verwerfen"
  },
  "auth": {
    "login": "Anmelden",
    "register": "Registrieren",
    "email": "Email",
    "password": "Passwort",
    "name": "Name",
    "familyName": "Familien-Name",
    "invalidCredentials": "Ungültige Anmeldedaten",
    "noAccount": "Noch kein Konto?",
    "hasAccount": "Schon ein Konto?"
  },
  "settings": {
    "title": "Einstellungen",
    "language": "Sprache",
    "profile": "Profil",
    "family": "Familie",
    "inviteMember": "Mitglied einladen",
    "members": "Mitglieder"
  },
  "common": {
    "loading": "Laden...",
    "error": "Fehler",
    "save": "Speichern",
    "cancel": "Abbrechen",
    "delete": "Löschen",
    "confirm": "Bestätigen"
  },
  "units": {
    "g": "g",
    "kg": "kg",
    "ml": "ml",
    "l": "l",
    "stueck": "Stück",
    "el": "EL",
    "tl": "TL",
    "prise": "Prise",
    "bund": "Bund",
    "dose": "Dose",
    "packung": "Packung"
  }
}
```

- [ ] **Step 4: Create English message file**

```json
// messages/en.json
{
  "nav": {
    "recipes": "Recipes",
    "calendar": "Calendar",
    "shopping": "Shopping List",
    "pantry": "Pantry",
    "suggestions": "Suggestions",
    "settings": "Settings",
    "logout": "Log out"
  },
  "dashboard": {
    "title": "My Recipes",
    "search": "Search recipes...",
    "addRecipe": "New Recipe",
    "scanRecipe": "Scan Recipe",
    "aiSuggestion": "AI Suggestion",
    "noRecipes": "No recipes yet",
    "favorites": "Favorites"
  },
  "recipe": {
    "servings": "Servings",
    "prepTime": "Prep Time",
    "cookTime": "Cook Time",
    "minutes": "min",
    "ingredients": "Ingredients",
    "instructions": "Instructions",
    "step": "Step",
    "edit": "Edit",
    "delete": "Delete",
    "addToCalendar": "Add to Calendar",
    "save": "Save",
    "cancel": "Cancel",
    "title": "Title",
    "description": "Description",
    "tags": "Tags",
    "source": "Source",
    "manual": "Manual",
    "ai_generated": "AI Generated",
    "scanned": "Scanned"
  },
  "calendar": {
    "title": "Meal Plan",
    "breakfast": "Breakfast",
    "lunch": "Lunch",
    "dinner": "Dinner",
    "snack": "Snack",
    "addMeal": "Add Meal",
    "prevWeek": "Previous Week",
    "nextWeek": "Next Week"
  },
  "shopping": {
    "title": "Shopping List",
    "generate": "Generate from Calendar",
    "from": "From",
    "to": "To",
    "addItem": "Add Item",
    "checked": "Done",
    "remaining": "Remaining"
  },
  "pantry": {
    "title": "Pantry",
    "addItem": "Add Ingredient",
    "empty": "No pantry items yet"
  },
  "suggestions": {
    "title": "Recipe Suggestions",
    "fromCollection": "From your collection",
    "generateNew": "Generate new recipe",
    "cuisine": "Cuisine",
    "preferences": "Preferences",
    "generate": "Generate",
    "save": "Save Recipe",
    "discard": "Discard"
  },
  "auth": {
    "login": "Log in",
    "register": "Register",
    "email": "Email",
    "password": "Password",
    "name": "Name",
    "familyName": "Family Name",
    "invalidCredentials": "Invalid credentials",
    "noAccount": "Don't have an account?",
    "hasAccount": "Already have an account?"
  },
  "settings": {
    "title": "Settings",
    "language": "Language",
    "profile": "Profile",
    "family": "Family",
    "inviteMember": "Invite Member",
    "members": "Members"
  },
  "common": {
    "loading": "Loading...",
    "error": "Error",
    "save": "Save",
    "cancel": "Cancel",
    "delete": "Delete",
    "confirm": "Confirm"
  },
  "units": {
    "g": "g",
    "kg": "kg",
    "ml": "ml",
    "l": "l",
    "stueck": "piece(s)",
    "el": "tbsp",
    "tl": "tsp",
    "prise": "pinch",
    "bund": "bunch",
    "dose": "can",
    "packung": "package"
  }
}
```

- [ ] **Step 5: Verify i18n works with dev server**

```bash
npm run dev
```

Visit `http://localhost:3000/de` and `http://localhost:3000/en` — both should render without errors.

- [ ] **Step 6: Commit**

```bash
git add .
git commit -m "feat: add next-intl i18n with German and English translations"
```

---

## Task 5: NavBar + Layout

**Files:**
- Create: `src/components/NavBar.tsx`, `src/components/LanguageSwitcher.tsx`
- Modify: `src/app/[locale]/layout.tsx`

- [ ] **Step 1: Create NavBar component**

```tsx
// src/components/NavBar.tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { signOut } from "next-auth/react";
import { LanguageSwitcher } from "./LanguageSwitcher";

const navItems = [
  { href: "/", label: "recipes", icon: "🍽️" },
  { href: "/calendar", label: "calendar", icon: "📅" },
  { href: "/shopping", label: "shopping", icon: "🛒" },
  { href: "/pantry", label: "pantry", icon: "📦" },
  { href: "/suggestions", label: "suggestions", icon: "✨" },
];

export function NavBar() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  // Remove locale prefix for matching
  const path = pathname.replace(/^\/(de|en)/, "") || "/";

  return (
    <nav className="bg-white border-b border-gray-200 px-4 py-3">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-1">
          {navItems.map((item) => {
            const isActive =
              item.href === "/"
                ? path === "/" || path === ""
                : path.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-indigo-100 text-indigo-700"
                    : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                <span className="mr-1">{item.icon}</span>
                <span className="hidden sm:inline">{t(item.label)}</span>
              </Link>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <Link
            href="/settings"
            className="px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100"
          >
            ⚙️
          </Link>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100"
          >
            {t("logout")}
          </button>
        </div>
      </div>
    </nav>
  );
}
```

- [ ] **Step 2: Create LanguageSwitcher**

```tsx
// src/components/LanguageSwitcher.tsx
"use client";

import { useLocale } from "next-intl";
import { useRouter, usePathname } from "next/navigation";

export function LanguageSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  function switchLocale(newLocale: string) {
    const newPath = pathname.replace(`/${locale}`, `/${newLocale}`);
    router.push(newPath);
  }

  return (
    <button
      onClick={() => switchLocale(locale === "de" ? "en" : "de")}
      className="px-2 py-1 rounded border text-xs font-medium text-gray-600 hover:bg-gray-100"
    >
      {locale === "de" ? "EN" : "DE"}
    </button>
  );
}
```

- [ ] **Step 3: Update root layout**

```tsx
// src/app/[locale]/layout.tsx
import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { SessionProvider } from "next-auth/react";
import { NavBar } from "@/components/NavBar";
import "../globals.css";

export const metadata: Metadata = {
  title: "Rezept-App",
  description: "Family recipe management",
};

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const messages = await getMessages();

  return (
    <html lang={locale}>
      <body className="bg-gray-50 min-h-screen">
        <SessionProvider>
          <NextIntlClientProvider messages={messages}>
            <NavBar />
            <main className="max-w-7xl mx-auto px-4 py-6">{children}</main>
          </NextIntlClientProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 4: Verify layout renders**

```bash
npm run dev
```

Visit `http://localhost:3000` — should see NavBar with recipe, calendar, shopping, pantry, suggestions links.

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add NavBar with i18n navigation and language switcher"
```

---

## Task 6: Recipe CRUD — API Routes

**Files:**
- Modify: `src/lib/validators.ts` (add recipe schemas)
- Create: `src/app/api/recipes/route.ts`, `src/app/api/recipes/[id]/route.ts`
- Create: `src/app/api/recipes/[id]/favorite/route.ts`

- [ ] **Step 1: Add recipe validators to validators.ts**

Append to `src/lib/validators.ts`:

```typescript
export const recipeIngredientSchema = z.object({
  name: z.string().min(1),
  category: z.string().default("sonstiges"),
  amount: z.number().positive(),
  unit: z.enum(["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"]),
});

export const createRecipeSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().optional(),
  servings: z.number().int().positive().default(4),
  prepTime: z.number().int().nonnegative().optional(),
  cookTime: z.number().int().nonnegative().optional(),
  instructions: z.array(z.string().min(1)),
  tags: z.array(z.string().min(1)).default([]),
  ingredients: z.array(recipeIngredientSchema).min(1),
  imageUrl: z.string().url().optional(),
  source: z.enum(["manual", "ai_generated", "scanned"]).default("manual"),
  language: z.enum(["de", "en"]).default("de"),
});

export const updateRecipeSchema = createRecipeSchema.partial();
```

- [ ] **Step 2: Write test for recipe validators**

Append to `__tests__/lib/validators.test.ts`:

```typescript
import { createRecipeSchema } from "@/lib/validators";

describe("createRecipeSchema", () => {
  it("requires at least one ingredient", () => {
    const result = createRecipeSchema.safeParse({
      title: "Test",
      instructions: ["Step 1"],
      ingredients: [],
    });
    expect(result.success).toBe(false);
  });

  it("accepts a valid recipe", () => {
    const result = createRecipeSchema.safeParse({
      title: "Pasta Carbonara",
      servings: 2,
      instructions: ["Nudeln kochen", "Sauce machen"],
      ingredients: [
        { name: "Spaghetti", amount: 200, unit: "g" },
        { name: "Speck", amount: 100, unit: "g" },
      ],
    });
    expect(result.success).toBe(true);
  });
});
```

- [ ] **Step 3: Run and verify tests pass**

```bash
npm test -- __tests__/lib/validators.test.ts
```

Expected: All tests PASS.

- [ ] **Step 4: Create recipes list/create API route**

```typescript
// src/app/api/recipes/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { createRecipeSchema } from "@/lib/validators";

export async function GET(request: NextRequest) {
  const user = await requireFamily();
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") || "";
  const tag = searchParams.get("tag");
  const favoritesOnly = searchParams.get("favorites") === "true";

  const recipes = await prisma.recipe.findMany({
    where: {
      familyId: user.familyId,
      ...(search && {
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ],
      }),
      ...(tag && { tags: { some: { tag: { name: tag } } } }),
      ...(favoritesOnly && {
        favorites: { some: { userId: user.id } },
      }),
    },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
      favorites: { where: { userId: user.id } },
      createdBy: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json(recipes);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  const body = await request.json();
  const parsed = createRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const { tags, ingredients, ...recipeData } = parsed.data;

  const recipe = await prisma.recipe.create({
    data: {
      ...recipeData,
      instructions: recipeData.instructions,
      createdById: user.id,
      familyId: user.familyId,
      tags: {
        create: await Promise.all(
          tags.map(async (tagName) => {
            const tag = await prisma.tag.upsert({
              where: { name: tagName },
              update: {},
              create: { name: tagName },
            });
            return { tagId: tag.id };
          })
        ),
      },
      ingredients: {
        create: await Promise.all(
          ingredients.map(async (ing) => {
            const ingredient = await prisma.ingredient.upsert({
              where: { name: ing.name },
              update: {},
              create: { name: ing.name, category: ing.category },
            });
            return {
              amount: ing.amount,
              unit: ing.unit,
              ingredientId: ingredient.id,
            };
          })
        ),
      },
    },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
    },
  });

  return NextResponse.json(recipe, { status: 201 });
}
```

- [ ] **Step 5: Create single recipe API route**

```typescript
// src/app/api/recipes/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { updateRecipeSchema } from "@/lib/validators";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  const { id } = await params;

  const recipe = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
      favorites: { where: { userId: user.id } },
      createdBy: { select: { name: true } },
    },
  });

  if (!recipe) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(recipe);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  const { id } = await params;
  const body = await request.json();
  const parsed = updateRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const existing = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { tags, ingredients, ...recipeData } = parsed.data;

  // Delete old relations if updating
  if (tags) {
    await prisma.recipeTag.deleteMany({ where: { recipeId: id } });
  }
  if (ingredients) {
    await prisma.recipeIngredient.deleteMany({ where: { recipeId: id } });
  }

  const recipe = await prisma.recipe.update({
    where: { id },
    data: {
      ...recipeData,
      ...(recipeData.instructions && {
        instructions: recipeData.instructions,
      }),
      ...(tags && {
        tags: {
          create: await Promise.all(
            tags.map(async (tagName) => {
              const tag = await prisma.tag.upsert({
                where: { name: tagName },
                update: {},
                create: { name: tagName },
              });
              return { tagId: tag.id };
            })
          ),
        },
      }),
      ...(ingredients && {
        ingredients: {
          create: await Promise.all(
            ingredients.map(async (ing) => {
              const ingredient = await prisma.ingredient.upsert({
                where: { name: ing.name },
                update: {},
                create: { name: ing.name, category: ing.category },
              });
              return {
                amount: ing.amount,
                unit: ing.unit,
                ingredientId: ingredient.id,
              };
            })
          ),
        },
      }),
    },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
    },
  });

  return NextResponse.json(recipe);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  const { id } = await params;

  const existing = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.recipe.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 6: Create favorite toggle API route**

```typescript
// src/app/api/recipes/[id]/favorite/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily } from "@/lib/auth-helpers";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  const { id } = await params;

  const recipe = await prisma.recipe.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!recipe) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.userFavorite.upsert({
    where: { userId_recipeId: { userId: user.id, recipeId: id } },
    update: {},
    create: { userId: user.id, recipeId: id },
  });

  return NextResponse.json({ favorited: true });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  const { id } = await params;

  await prisma.userFavorite.deleteMany({
    where: { userId: user.id, recipeId: id },
  });

  return NextResponse.json({ favorited: false });
}
```

- [ ] **Step 7: Commit**

```bash
git add .
git commit -m "feat: add recipe CRUD API routes with search, tags, favorites"
```

---

## Task 7: Recipe UI — Dashboard, Detail, Form

**Files:**
- Create: `src/components/RecipeCard.tsx`, `src/components/SearchBar.tsx`, `src/components/TagFilter.tsx`
- Create: `src/components/RecipeForm.tsx`, `src/components/IngredientInput.tsx`, `src/components/InstructionEditor.tsx`
- Create: `src/components/ServingsAdjuster.tsx`, `src/components/ImageUpload.tsx`
- Modify: `src/app/[locale]/page.tsx` (dashboard)
- Create: `src/app/[locale]/recipes/[id]/page.tsx`, `src/app/[locale]/recipes/new/page.tsx`, `src/app/[locale]/recipes/[id]/edit/page.tsx`

- [ ] **Step 1: Create RecipeCard component**

```tsx
// src/components/RecipeCard.tsx
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

type Recipe = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  prepTime: number | null;
  cookTime: number | null;
  tags: { tag: { name: string } }[];
  favorites: { userId: string }[];
};

export function RecipeCard({
  recipe,
  onToggleFavorite,
}: {
  recipe: Recipe;
  onToggleFavorite: (id: string, isFav: boolean) => void;
}) {
  const t = useTranslations("recipe");
  const isFavorite = recipe.favorites.length > 0;
  const totalTime = (recipe.prepTime || 0) + (recipe.cookTime || 0);

  return (
    <Link
      href={`/recipes/${recipe.id}`}
      className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden hover:shadow-md transition-shadow"
    >
      {recipe.imageUrl ? (
        <img
          src={recipe.imageUrl}
          alt={recipe.title}
          className="w-full h-40 object-cover"
        />
      ) : (
        <div className="w-full h-40 bg-gradient-to-br from-indigo-100 to-purple-100 flex items-center justify-center text-4xl">
          🍽️
        </div>
      )}
      <div className="p-4">
        <div className="flex justify-between items-start">
          <h3 className="font-semibold text-lg">{recipe.title}</h3>
          <button
            onClick={(e) => {
              e.preventDefault();
              onToggleFavorite(recipe.id, isFavorite);
            }}
            className="text-xl"
          >
            {isFavorite ? "⭐" : "☆"}
          </button>
        </div>
        {recipe.description && (
          <p className="text-gray-500 text-sm mt-1 line-clamp-2">
            {recipe.description}
          </p>
        )}
        {totalTime > 0 && (
          <p className="text-gray-400 text-xs mt-2">
            {totalTime} {t("minutes")}
          </p>
        )}
        <div className="flex flex-wrap gap-1 mt-2">
          {recipe.tags.map(({ tag }) => (
            <span
              key={tag.name}
              className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-xs rounded-full"
            >
              {tag.name}
            </span>
          ))}
        </div>
      </div>
    </Link>
  );
}
```

- [ ] **Step 2: Create SearchBar component**

```tsx
// src/components/SearchBar.tsx
"use client";

import { useTranslations } from "next-intl";

export function SearchBar({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useTranslations("dashboard");

  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={t("search")}
      className="w-full max-w-md border rounded-lg px-4 py-2 text-sm"
    />
  );
}
```

- [ ] **Step 3: Create TagFilter component**

```tsx
// src/components/TagFilter.tsx
"use client";

export function TagFilter({
  tags,
  selected,
  onSelect,
}: {
  tags: string[];
  selected: string | null;
  onSelect: (tag: string | null) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {tags.map((tag) => (
        <button
          key={tag}
          onClick={() => onSelect(selected === tag ? null : tag)}
          className={`px-3 py-1 text-xs rounded-full ${
            selected === tag
              ? "bg-indigo-600 text-white"
              : "bg-gray-100 text-gray-700 hover:bg-gray-200"
          }`}
        >
          {tag}
        </button>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Build Dashboard page**

```tsx
// src/app/[locale]/page.tsx
"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { RecipeCard } from "@/components/RecipeCard";
import { SearchBar } from "@/components/SearchBar";
import { TagFilter } from "@/components/TagFilter";

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const [recipes, setRecipes] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [allTags, setAllTags] = useState<string[]>([]);

  const fetchRecipes = useCallback(async () => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (selectedTag) params.set("tag", selectedTag);
    if (favoritesOnly) params.set("favorites", "true");
    const res = await fetch(`/api/recipes?${params}`);
    const data = await res.json();
    setRecipes(data);
    const tags = [
      ...new Set(
        data.flatMap((r: any) => r.tags.map((t: any) => t.tag.name))
      ),
    ] as string[];
    setAllTags(tags);
  }, [search, selectedTag, favoritesOnly]);

  useEffect(() => {
    fetchRecipes();
  }, [fetchRecipes]);

  async function toggleFavorite(recipeId: string, isFav: boolean) {
    await fetch(`/api/recipes/${recipeId}/favorite`, {
      method: isFav ? "DELETE" : "POST",
    });
    fetchRecipes();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <div className="flex gap-2">
          <Link
            href="/recipes/new"
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-indigo-700"
          >
            + {t("addRecipe")}
          </Link>
          <Link
            href="/recipes/scan"
            className="bg-white border px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            📷 {t("scanRecipe")}
          </Link>
          <Link
            href="/suggestions"
            className="bg-white border px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            ✨ {t("aiSuggestion")}
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <SearchBar value={search} onChange={setSearch} />
        <button
          onClick={() => setFavoritesOnly(!favoritesOnly)}
          className={`px-3 py-1 text-sm rounded-full ${
            favoritesOnly
              ? "bg-yellow-100 text-yellow-800"
              : "bg-gray-100 text-gray-700"
          }`}
        >
          ⭐ {t("favorites")}
        </button>
      </div>

      {allTags.length > 0 && (
        <TagFilter
          tags={allTags}
          selected={selectedTag}
          onSelect={setSelectedTag}
        />
      )}

      {recipes.length === 0 ? (
        <p className="text-gray-500 text-center py-12">{t("noRecipes")}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {recipes.map((recipe) => (
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              onToggleFavorite={toggleFavorite}
            />
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 5: Create IngredientInput component**

```tsx
// src/components/IngredientInput.tsx
"use client";

import { useTranslations } from "next-intl";

type IngredientRow = {
  name: string;
  amount: number;
  unit: string;
  category: string;
};

const UNITS = ["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"];

export function IngredientInput({
  ingredients,
  onChange,
}: {
  ingredients: IngredientRow[];
  onChange: (ingredients: IngredientRow[]) => void;
}) {
  const t = useTranslations("units");

  function updateRow(index: number, field: string, value: string | number) {
    const updated = [...ingredients];
    updated[index] = { ...updated[index], [field]: value };
    onChange(updated);
  }

  function addRow() {
    onChange([...ingredients, { name: "", amount: 0, unit: "g", category: "sonstiges" }]);
  }

  function removeRow(index: number) {
    onChange(ingredients.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-2">
      {ingredients.map((ing, i) => (
        <div key={i} className="flex gap-2 items-center">
          <input
            value={ing.name}
            onChange={(e) => updateRow(i, "name", e.target.value)}
            placeholder="Zutat"
            className="flex-1 border rounded px-3 py-1.5 text-sm"
          />
          <input
            type="number"
            value={ing.amount || ""}
            onChange={(e) => updateRow(i, "amount", Number(e.target.value))}
            placeholder="Menge"
            className="w-20 border rounded px-3 py-1.5 text-sm"
          />
          <select
            value={ing.unit}
            onChange={(e) => updateRow(i, "unit", e.target.value)}
            className="border rounded px-2 py-1.5 text-sm"
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t(u)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => removeRow(i)}
            className="text-red-500 hover:text-red-700 px-1"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addRow}
        className="text-sm text-indigo-600 hover:underline"
      >
        + Zutat hinzufügen
      </button>
    </div>
  );
}
```

- [ ] **Step 6: Create InstructionEditor component**

```tsx
// src/components/InstructionEditor.tsx
"use client";

import { useTranslations } from "next-intl";

export function InstructionEditor({
  steps,
  onChange,
}: {
  steps: string[];
  onChange: (steps: string[]) => void;
}) {
  const t = useTranslations("recipe");

  function updateStep(index: number, value: string) {
    const updated = [...steps];
    updated[index] = value;
    onChange(updated);
  }

  function addStep() {
    onChange([...steps, ""]);
  }

  function removeStep(index: number) {
    onChange(steps.filter((_, i) => i !== index));
  }

  function moveStep(index: number, direction: -1 | 1) {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= steps.length) return;
    const updated = [...steps];
    [updated[index], updated[newIndex]] = [updated[newIndex], updated[index]];
    onChange(updated);
  }

  return (
    <div className="space-y-2">
      {steps.map((step, i) => (
        <div key={i} className="flex gap-2 items-start">
          <span className="text-sm text-gray-400 pt-2 w-8">
            {t("step")} {i + 1}
          </span>
          <textarea
            value={step}
            onChange={(e) => updateStep(i, e.target.value)}
            rows={2}
            className="flex-1 border rounded px-3 py-1.5 text-sm resize-y"
          />
          <div className="flex flex-col gap-1">
            <button type="button" onClick={() => moveStep(i, -1)} className="text-gray-400 hover:text-gray-600 text-xs">▲</button>
            <button type="button" onClick={() => moveStep(i, 1)} className="text-gray-400 hover:text-gray-600 text-xs">▼</button>
            <button type="button" onClick={() => removeStep(i)} className="text-red-500 hover:text-red-700 text-xs">✕</button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={addStep}
        className="text-sm text-indigo-600 hover:underline"
      >
        + Schritt hinzufügen
      </button>
    </div>
  );
}
```

- [ ] **Step 7: Create RecipeForm component (used by new + edit pages)**

```tsx
// src/components/RecipeForm.tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { IngredientInput } from "./IngredientInput";
import { InstructionEditor } from "./InstructionEditor";

type RecipeData = {
  title: string;
  description: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  instructions: string[];
  tags: string[];
  ingredients: { name: string; amount: number; unit: string; category: string }[];
  imageUrl?: string;
};

const defaultData: RecipeData = {
  title: "",
  description: "",
  servings: 4,
  prepTime: 0,
  cookTime: 0,
  instructions: [""],
  tags: [],
  ingredients: [{ name: "", amount: 0, unit: "g", category: "sonstiges" }],
};

export function RecipeForm({
  initial,
  recipeId,
}: {
  initial?: Partial<RecipeData>;
  recipeId?: string;
}) {
  const t = useTranslations("recipe");
  const router = useRouter();
  const [data, setData] = useState<RecipeData>({ ...defaultData, ...initial });
  const [tagInput, setTagInput] = useState("");
  const [loading, setLoading] = useState(false);

  function update<K extends keyof RecipeData>(key: K, value: RecipeData[K]) {
    setData((d) => ({ ...d, [key]: value }));
  }

  function addTag() {
    const tag = tagInput.trim();
    if (tag && !data.tags.includes(tag)) {
      update("tags", [...data.tags, tag]);
    }
    setTagInput("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const url = recipeId ? `/api/recipes/${recipeId}` : "/api/recipes";
    const method = recipeId ? "PUT" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    setLoading(false);
    if (res.ok) {
      const recipe = await res.json();
      router.push(`/recipes/${recipe.id}`);
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-2xl space-y-6">
      <div>
        <label className="block text-sm font-medium mb-1">{t("title")}</label>
        <input
          value={data.title}
          onChange={(e) => update("title", e.target.value)}
          required
          className="w-full border rounded-lg px-4 py-2"
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">{t("description")}</label>
        <textarea
          value={data.description}
          onChange={(e) => update("description", e.target.value)}
          rows={3}
          className="w-full border rounded-lg px-4 py-2"
        />
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium mb-1">{t("servings")}</label>
          <input
            type="number"
            value={data.servings}
            onChange={(e) => update("servings", Number(e.target.value))}
            min={1}
            className="w-full border rounded-lg px-4 py-2"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{t("prepTime")} ({t("minutes")})</label>
          <input
            type="number"
            value={data.prepTime || ""}
            onChange={(e) => update("prepTime", Number(e.target.value))}
            min={0}
            className="w-full border rounded-lg px-4 py-2"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{t("cookTime")} ({t("minutes")})</label>
          <input
            type="number"
            value={data.cookTime || ""}
            onChange={(e) => update("cookTime", Number(e.target.value))}
            min={0}
            className="w-full border rounded-lg px-4 py-2"
          />
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">{t("tags")}</label>
        <div className="flex gap-2 mb-2">
          {data.tags.map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-xs rounded-full flex items-center gap-1"
            >
              {tag}
              <button
                type="button"
                onClick={() => update("tags", data.tags.filter((t) => t !== tag))}
                className="text-indigo-400 hover:text-indigo-600"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTag())}
            placeholder="Tag eingeben..."
            className="border rounded px-3 py-1.5 text-sm"
          />
          <button
            type="button"
            onClick={addTag}
            className="text-sm text-indigo-600 hover:underline"
          >
            +
          </button>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium mb-2">{t("ingredients")}</label>
        <IngredientInput
          ingredients={data.ingredients}
          onChange={(v) => update("ingredients", v)}
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-2">{t("instructions")}</label>
        <InstructionEditor
          steps={data.instructions}
          onChange={(v) => update("instructions", v)}
        />
      </div>

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={loading}
          className="bg-indigo-600 text-white px-6 py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {loading ? "..." : t("save")}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="px-6 py-2 rounded-lg border hover:bg-gray-50"
        >
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
```

- [ ] **Step 8: Create recipe pages (new, detail, edit)**

Create new recipe page:
```tsx
// src/app/[locale]/recipes/new/page.tsx
import { RecipeForm } from "@/components/RecipeForm";

export default function NewRecipePage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Neues Rezept</h1>
      <RecipeForm />
    </div>
  );
}
```

Create recipe detail page:
```tsx
// src/app/[locale]/recipes/[id]/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { ServingsAdjuster } from "@/components/ServingsAdjuster";

export default function RecipeDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const t = useTranslations("recipe");
  const tUnits = useTranslations("units");
  const [recipe, setRecipe] = useState<any>(null);
  const [servingsMultiplier, setServingsMultiplier] = useState(1);

  useEffect(() => {
    fetch(`/api/recipes/${id}`)
      .then((r) => r.json())
      .then(setRecipe);
  }, [id]);

  if (!recipe) return <p>Loading...</p>;

  const isFav = recipe.favorites?.length > 0;

  async function toggleFav() {
    await fetch(`/api/recipes/${id}/favorite`, {
      method: isFav ? "DELETE" : "POST",
    });
    const updated = await fetch(`/api/recipes/${id}`).then((r) => r.json());
    setRecipe(updated);
  }

  async function handleDelete() {
    if (!confirm("Rezept wirklich löschen?")) return;
    await fetch(`/api/recipes/${id}`, { method: "DELETE" });
    router.push("/");
  }

  return (
    <div className="max-w-3xl space-y-6">
      {recipe.imageUrl && (
        <img
          src={recipe.imageUrl}
          alt={recipe.title}
          className="w-full h-64 object-cover rounded-xl"
        />
      )}
      <div className="flex items-start justify-between">
        <h1 className="text-3xl font-bold">{recipe.title}</h1>
        <button onClick={toggleFav} className="text-2xl">
          {isFav ? "⭐" : "☆"}
        </button>
      </div>
      {recipe.description && (
        <p className="text-gray-600">{recipe.description}</p>
      )}

      <div className="flex gap-4 text-sm text-gray-500">
        {recipe.prepTime && (
          <span>
            {t("prepTime")}: {recipe.prepTime} {t("minutes")}
          </span>
        )}
        {recipe.cookTime && (
          <span>
            {t("cookTime")}: {recipe.cookTime} {t("minutes")}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {recipe.tags?.map((rt: any) => (
          <span
            key={rt.tag.name}
            className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-xs rounded-full"
          >
            {rt.tag.name}
          </span>
        ))}
      </div>

      <ServingsAdjuster
        baseServings={recipe.servings}
        onChange={setServingsMultiplier}
      />

      <div>
        <h2 className="text-xl font-semibold mb-3">{t("ingredients")}</h2>
        <ul className="space-y-1">
          {recipe.ingredients?.map((ri: any) => (
            <li key={ri.id} className="flex gap-2">
              <span className="font-medium">
                {(Number(ri.amount) * servingsMultiplier).toFixed(
                  Number(ri.amount) * servingsMultiplier % 1 === 0 ? 0 : 1
                )}
              </span>
              <span className="text-gray-500">{tUnits(ri.unit)}</span>
              <span>{ri.ingredient.name}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h2 className="text-xl font-semibold mb-3">{t("instructions")}</h2>
        <ol className="space-y-3">
          {(recipe.instructions as string[])?.map(
            (step: string, i: number) => (
              <li key={i} className="flex gap-3">
                <span className="flex-shrink-0 w-7 h-7 bg-indigo-100 text-indigo-700 rounded-full flex items-center justify-center text-sm font-medium">
                  {i + 1}
                </span>
                <p>{step}</p>
              </li>
            )
          )}
        </ol>
      </div>

      <div className="flex gap-3 pt-4 border-t">
        <Link
          href={`/recipes/${id}/edit`}
          className="px-4 py-2 bg-white border rounded-lg text-sm hover:bg-gray-50"
        >
          {t("edit")}
        </Link>
        <Link
          href={`/calendar?addRecipe=${id}`}
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm hover:bg-indigo-700"
        >
          {t("addToCalendar")}
        </Link>
        <button
          onClick={handleDelete}
          className="px-4 py-2 text-red-600 border border-red-200 rounded-lg text-sm hover:bg-red-50"
        >
          {t("delete")}
        </button>
      </div>
    </div>
  );
}
```

Create ServingsAdjuster:
```tsx
// src/components/ServingsAdjuster.tsx
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export function ServingsAdjuster({
  baseServings,
  onChange,
}: {
  baseServings: number;
  onChange: (multiplier: number) => void;
}) {
  const t = useTranslations("recipe");
  const [servings, setServings] = useState(baseServings);

  function update(val: number) {
    const clamped = Math.max(1, val);
    setServings(clamped);
    onChange(clamped / baseServings);
  }

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm font-medium">{t("servings")}:</span>
      <button
        onClick={() => update(servings - 1)}
        className="w-8 h-8 rounded-full border flex items-center justify-center hover:bg-gray-100"
      >
        -
      </button>
      <span className="text-lg font-semibold w-8 text-center">{servings}</span>
      <button
        onClick={() => update(servings + 1)}
        className="w-8 h-8 rounded-full border flex items-center justify-center hover:bg-gray-100"
      >
        +
      </button>
    </div>
  );
}
```

Create edit recipe page:
```tsx
// src/app/[locale]/recipes/[id]/edit/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { RecipeForm } from "@/components/RecipeForm";

export default function EditRecipePage() {
  const { id } = useParams();
  const [recipe, setRecipe] = useState<any>(null);

  useEffect(() => {
    fetch(`/api/recipes/${id}`)
      .then((r) => r.json())
      .then((data) => {
        setRecipe({
          title: data.title,
          description: data.description || "",
          servings: data.servings,
          prepTime: data.prepTime || 0,
          cookTime: data.cookTime || 0,
          instructions: data.instructions,
          tags: data.tags.map((t: any) => t.tag.name),
          ingredients: data.ingredients.map((ri: any) => ({
            name: ri.ingredient.name,
            amount: Number(ri.amount),
            unit: ri.unit,
            category: ri.ingredient.category,
          })),
          imageUrl: data.imageUrl,
        });
      });
  }, [id]);

  if (!recipe) return <p>Loading...</p>;

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Rezept bearbeiten</h1>
      <RecipeForm initial={recipe} recipeId={id as string} />
    </div>
  );
}
```

- [ ] **Step 9: Verify recipe flow manually**

```bash
npm run dev
```

Create a recipe, view it, edit it, mark as favorite, delete it. All should work.

- [ ] **Step 10: Commit**

```bash
git add .
git commit -m "feat: add recipe UI — dashboard grid, detail view, create/edit forms"
```

---

## Task 8: Calendar / Meal Planning

**Files:**
- Create: `src/app/api/calendar/route.ts`
- Create: `src/components/WeekCalendar.tsx`, `src/components/MealSlot.tsx`, `src/components/RecipePicker.tsx`
- Create: `src/app/[locale]/calendar/page.tsx`
- Modify: `src/lib/validators.ts` (add calendar schemas)

- [ ] **Step 1: Add calendar validators**

Append to `src/lib/validators.ts`:

```typescript
export const createMealPlanSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  recipeId: z.string().uuid(),
  servings: z.number().int().positive().default(4),
});

export const deleteMealPlanSchema = z.object({
  id: z.string().uuid(),
});
```

- [ ] **Step 2: Create calendar API route**

```typescript
// src/app/api/calendar/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { createMealPlanSchema } from "@/lib/validators";

export async function GET(request: NextRequest) {
  const user = await requireFamily();
  const { searchParams } = new URL(request.url);
  const startDate = searchParams.get("start");
  const endDate = searchParams.get("end");

  if (!startDate || !endDate) {
    return badRequest("start and end dates required");
  }

  const meals = await prisma.mealPlan.findMany({
    where: {
      familyId: user.familyId,
      date: {
        gte: new Date(startDate),
        lte: new Date(endDate),
      },
    },
    include: {
      recipe: {
        select: { id: true, title: true, imageUrl: true },
      },
    },
    orderBy: [{ date: "asc" }, { mealType: "asc" }],
  });

  return NextResponse.json(meals);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  const body = await request.json();
  const parsed = createMealPlanSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const meal = await prisma.mealPlan.upsert({
    where: {
      familyId_date_mealType: {
        familyId: user.familyId,
        date: new Date(parsed.data.date),
        mealType: parsed.data.mealType,
      },
    },
    update: {
      recipeId: parsed.data.recipeId,
      servings: parsed.data.servings,
    },
    create: {
      date: new Date(parsed.data.date),
      mealType: parsed.data.mealType,
      recipeId: parsed.data.recipeId,
      servings: parsed.data.servings,
      userId: user.id,
      familyId: user.familyId,
    },
    include: {
      recipe: { select: { id: true, title: true, imageUrl: true } },
    },
  });

  return NextResponse.json(meal, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");

  await prisma.mealPlan.deleteMany({
    where: { id, familyId: user.familyId },
  });

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 3: Create RecipePicker modal component**

```tsx
// src/components/RecipePicker.tsx
"use client";

import { useEffect, useState } from "react";

export function RecipePicker({
  onSelect,
  onClose,
}: {
  onSelect: (recipeId: string) => void;
  onClose: () => void;
}) {
  const [recipes, setRecipes] = useState<any[]>([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetch(`/api/recipes?search=${encodeURIComponent(search)}`)
      .then((r) => r.json())
      .then(setRecipes);
  }, [search]);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[80vh] flex flex-col">
        <div className="p-4 border-b flex justify-between items-center">
          <h3 className="font-semibold">Rezept wählen</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>
        <div className="p-4 border-b">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Suchen..."
            className="w-full border rounded-lg px-3 py-2 text-sm"
            autoFocus
          />
        </div>
        <div className="overflow-y-auto flex-1 p-2">
          {recipes.map((r) => (
            <button
              key={r.id}
              onClick={() => onSelect(r.id)}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-gray-100 flex items-center gap-3"
            >
              {r.imageUrl ? (
                <img src={r.imageUrl} alt="" className="w-10 h-10 rounded object-cover" />
              ) : (
                <div className="w-10 h-10 rounded bg-indigo-50 flex items-center justify-center">🍽️</div>
              )}
              <div>
                <p className="font-medium text-sm">{r.title}</p>
                <p className="text-xs text-gray-400">
                  {r.tags?.map((t: any) => t.tag.name).join(", ")}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Create WeekCalendar and MealSlot components**

```tsx
// src/components/MealSlot.tsx
"use client";

import { useTranslations } from "next-intl";

type Meal = {
  id: string;
  mealType: string;
  recipe: { id: string; title: string; imageUrl: string | null };
};

export function MealSlot({
  mealType,
  meal,
  onAdd,
  onRemove,
}: {
  mealType: string;
  meal?: Meal;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  const t = useTranslations("calendar");

  return (
    <div className="border rounded-lg p-2 min-h-[60px]">
      <p className="text-xs text-gray-400 mb-1">{t(mealType)}</p>
      {meal ? (
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-medium truncate">{meal.recipe.title}</span>
          <button
            onClick={() => onRemove(meal.id)}
            className="text-gray-300 hover:text-red-500 text-xs flex-shrink-0"
          >
            ✕
          </button>
        </div>
      ) : (
        <button
          onClick={onAdd}
          className="text-xs text-gray-400 hover:text-indigo-600 w-full text-center"
        >
          +
        </button>
      )}
    </div>
  );
}
```

```tsx
// src/components/WeekCalendar.tsx
"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { MealSlot } from "./MealSlot";
import { RecipePicker } from "./RecipePicker";

const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;
const DAY_NAMES_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(d: Date): string {
  return d.toISOString().split("T")[0];
}

export function WeekCalendar() {
  const t = useTranslations("calendar");
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));
  const [meals, setMeals] = useState<any[]>([]);
  const [picker, setPicker] = useState<{
    date: string;
    mealType: string;
  } | null>(null);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });

  const fetchMeals = useCallback(async () => {
    const start = formatDate(weekDays[0]);
    const end = formatDate(weekDays[6]);
    const res = await fetch(`/api/calendar?start=${start}&end=${end}`);
    setMeals(await res.json());
  }, [weekStart]);

  useEffect(() => {
    fetchMeals();
  }, [fetchMeals]);

  function navigate(dir: number) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + dir * 7);
    setWeekStart(d);
  }

  async function addMeal(recipeId: string) {
    if (!picker) return;
    await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: picker.date,
        mealType: picker.mealType,
        recipeId,
      }),
    });
    setPicker(null);
    fetchMeals();
  }

  async function removeMeal(id: string) {
    await fetch(`/api/calendar?id=${id}`, { method: "DELETE" });
    fetchMeals();
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => navigate(-1)} className="px-3 py-1 border rounded hover:bg-gray-100 text-sm">
          {t("prevWeek")}
        </button>
        <h2 className="font-semibold">
          {weekDays[0].toLocaleDateString("de")} – {weekDays[6].toLocaleDateString("de")}
        </h2>
        <button onClick={() => navigate(1)} className="px-3 py-1 border rounded hover:bg-gray-100 text-sm">
          {t("nextWeek")}
        </button>
      </div>

      <div className="grid grid-cols-7 gap-2">
        {weekDays.map((day, i) => {
          const dateStr = formatDate(day);
          return (
            <div key={dateStr} className="space-y-1">
              <p className="text-center text-sm font-medium">
                {DAY_NAMES_DE[i]}
                <br />
                <span className="text-gray-400 text-xs">{day.getDate()}.{day.getMonth() + 1}</span>
              </p>
              {MEAL_TYPES.map((mt) => {
                const meal = meals.find(
                  (m: any) => formatDate(new Date(m.date)) === dateStr && m.mealType === mt
                );
                return (
                  <MealSlot
                    key={mt}
                    mealType={mt}
                    meal={meal}
                    onAdd={() => setPicker({ date: dateStr, mealType: mt })}
                    onRemove={removeMeal}
                  />
                );
              })}
            </div>
          );
        })}
      </div>

      {picker && (
        <RecipePicker
          onSelect={addMeal}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 5: Create calendar page**

```tsx
// src/app/[locale]/calendar/page.tsx
import { useTranslations } from "next-intl";
import { WeekCalendar } from "@/components/WeekCalendar";

export default function CalendarPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Wochenplan</h1>
      <WeekCalendar />
    </div>
  );
}
```

Note: If this page needs `useTranslations` at top level, make it a client component or use `getTranslations` for server component.

- [ ] **Step 6: Verify calendar flow**

```bash
npm run dev
```

Navigate to calendar, add meals to different slots, remove them, navigate between weeks.

- [ ] **Step 7: Commit**

```bash
git add .
git commit -m "feat: add calendar with week view, meal slots, and recipe picker"
```

---

## Task 9: Pantry Management

**Files:**
- Create: `src/app/api/pantry/route.ts`
- Create: `src/components/PantryList.tsx`
- Create: `src/app/[locale]/pantry/page.tsx`
- Modify: `src/lib/validators.ts`

- [ ] **Step 1: Add pantry validators**

Append to `src/lib/validators.ts`:

```typescript
export const createPantryItemSchema = z.object({
  ingredientName: z.string().min(1),
  category: z.string().default("sonstiges"),
  amount: z.number().positive().optional(),
  unit: z.enum(["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"]).optional(),
});
```

- [ ] **Step 2: Create pantry API route**

```typescript
// src/app/api/pantry/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { createPantryItemSchema } from "@/lib/validators";

export async function GET() {
  const user = await requireFamily();

  const items = await prisma.pantryItem.findMany({
    where: { familyId: user.familyId },
    include: { ingredient: true },
    orderBy: { ingredient: { category: "asc" } },
  });

  return NextResponse.json(items);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  const body = await request.json();
  const parsed = createPantryItemSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const ingredient = await prisma.ingredient.upsert({
    where: { name: parsed.data.ingredientName },
    update: {},
    create: { name: parsed.data.ingredientName, category: parsed.data.category },
  });

  const item = await prisma.pantryItem.upsert({
    where: {
      familyId_ingredientId: {
        familyId: user.familyId,
        ingredientId: ingredient.id,
      },
    },
    update: { amount: parsed.data.amount, unit: parsed.data.unit },
    create: {
      familyId: user.familyId,
      ingredientId: ingredient.id,
      amount: parsed.data.amount,
      unit: parsed.data.unit,
    },
    include: { ingredient: true },
  });

  return NextResponse.json(item, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await requireFamily();
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");

  await prisma.pantryItem.deleteMany({
    where: { id, familyId: user.familyId },
  });

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 3: Create PantryList component and page**

```tsx
// src/components/PantryList.tsx
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

export function PantryList() {
  const t = useTranslations("pantry");
  const tUnits = useTranslations("units");
  const [items, setItems] = useState<any[]>([]);
  const [name, setName] = useState("");

  async function fetchItems() {
    const res = await fetch("/api/pantry");
    setItems(await res.json());
  }

  useEffect(() => {
    fetchItems();
  }, []);

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await fetch("/api/pantry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ingredientName: name.trim() }),
    });
    setName("");
    fetchItems();
  }

  async function removeItem(id: string) {
    await fetch(`/api/pantry?id=${id}`, { method: "DELETE" });
    fetchItems();
  }

  const grouped = items.reduce((acc: Record<string, any[]>, item) => {
    const cat = item.ingredient.category;
    (acc[cat] ||= []).push(item);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <form onSubmit={addItem} className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("addItem")}
          className="flex-1 border rounded-lg px-4 py-2"
        />
        <button
          type="submit"
          className="bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700"
        >
          +
        </button>
      </form>

      {items.length === 0 ? (
        <p className="text-gray-500 text-center py-8">{t("empty")}</p>
      ) : (
        Object.entries(grouped).map(([category, catItems]) => (
          <div key={category}>
            <h3 className="text-sm font-semibold text-gray-500 uppercase mb-2">
              {category}
            </h3>
            <div className="space-y-1">
              {catItems.map((item: any) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between bg-white rounded-lg px-4 py-2 border"
                >
                  <span>{item.ingredient.name}</span>
                  <div className="flex items-center gap-2">
                    {item.amount && (
                      <span className="text-sm text-gray-400">
                        {Number(item.amount)} {item.unit ? tUnits(item.unit) : ""}
                      </span>
                    )}
                    <button
                      onClick={() => removeItem(item.id)}
                      className="text-gray-300 hover:text-red-500"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
```

```tsx
// src/app/[locale]/pantry/page.tsx
import { PantryList } from "@/components/PantryList";

export default function PantryPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Vorrat</h1>
      <PantryList />
    </div>
  );
}
```

- [ ] **Step 4: Verify pantry flow**

```bash
npm run dev
```

Add items to pantry, view grouped by category, remove items.

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add pantry management with category grouping"
```

---

## Task 10: Shopping List

**Files:**
- Create: `src/lib/shopping.ts`
- Create: `__tests__/lib/shopping.test.ts`
- Create: `src/app/api/shopping/route.ts`, `src/app/api/shopping/[id]/items/route.ts`
- Create: `src/components/ShoppingListView.tsx`
- Create: `src/app/[locale]/shopping/page.tsx`
- Modify: `src/lib/validators.ts`

- [ ] **Step 1: Write test for shopping list aggregation**

```typescript
// __tests__/lib/shopping.test.ts
import { describe, it, expect } from "vitest";
import { aggregateIngredients, subtractPantry } from "@/lib/shopping";

describe("aggregateIngredients", () => {
  it("merges same ingredients with same units", () => {
    const ingredients = [
      { ingredientId: "1", name: "Mehl", amount: 200, unit: "g", category: "Mehl" },
      { ingredientId: "1", name: "Mehl", amount: 300, unit: "g", category: "Mehl" },
    ];
    const result = aggregateIngredients(ingredients);
    expect(result).toHaveLength(1);
    expect(result[0].amount).toBe(500);
  });

  it("keeps different ingredients separate", () => {
    const ingredients = [
      { ingredientId: "1", name: "Mehl", amount: 200, unit: "g", category: "Mehl" },
      { ingredientId: "2", name: "Zucker", amount: 100, unit: "g", category: "Zucker" },
    ];
    const result = aggregateIngredients(ingredients);
    expect(result).toHaveLength(2);
  });

  it("keeps same ingredient with different units separate", () => {
    const ingredients = [
      { ingredientId: "1", name: "Milch", amount: 200, unit: "ml", category: "Milch" },
      { ingredientId: "1", name: "Milch", amount: 1, unit: "l", category: "Milch" },
    ];
    const result = aggregateIngredients(ingredients);
    expect(result).toHaveLength(2);
  });
});

describe("subtractPantry", () => {
  it("removes items that are in the pantry", () => {
    const items = [
      { ingredientId: "1", name: "Mehl", amount: 500, unit: "g", category: "Mehl" },
      { ingredientId: "2", name: "Zucker", amount: 100, unit: "g", category: "Zucker" },
    ];
    const pantry = [{ ingredientId: "1" }];
    const result = subtractPantry(items, pantry);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Zucker");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- __tests__/lib/shopping.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement shopping aggregation logic**

```typescript
// src/lib/shopping.ts
type IngredientItem = {
  ingredientId: string;
  name: string;
  amount: number;
  unit: string;
  category: string;
};

export function aggregateIngredients(items: IngredientItem[]): IngredientItem[] {
  const map = new Map<string, IngredientItem>();

  for (const item of items) {
    const key = `${item.ingredientId}-${item.unit}`;
    const existing = map.get(key);
    if (existing) {
      existing.amount += item.amount;
    } else {
      map.set(key, { ...item });
    }
  }

  return [...map.values()];
}

export function subtractPantry(
  items: IngredientItem[],
  pantry: { ingredientId: string }[]
): IngredientItem[] {
  const pantryIds = new Set(pantry.map((p) => p.ingredientId));
  return items.filter((item) => !pantryIds.has(item.ingredientId));
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- __tests__/lib/shopping.test.ts
```

Expected: All 4 tests PASS.

- [ ] **Step 5: Add shopping validators**

Append to `src/lib/validators.ts`:

```typescript
export const generateShoppingListSchema = z.object({
  name: z.string().min(1).default("Einkaufsliste"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const checkItemSchema = z.object({
  itemId: z.string().uuid(),
  checked: z.boolean(),
});
```

- [ ] **Step 6: Create shopping list API routes**

```typescript
// src/app/api/shopping/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { generateShoppingListSchema } from "@/lib/validators";
import { aggregateIngredients, subtractPantry } from "@/lib/shopping";

export async function GET() {
  const user = await requireFamily();

  const lists = await prisma.shoppingList.findMany({
    where: { familyId: user.familyId },
    include: {
      items: {
        include: { ingredient: true },
        orderBy: { ingredient: { category: "asc" } },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(lists);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  const body = await request.json();
  const parsed = generateShoppingListSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  // Get all meals in date range
  const meals = await prisma.mealPlan.findMany({
    where: {
      familyId: user.familyId,
      date: {
        gte: new Date(parsed.data.startDate),
        lte: new Date(parsed.data.endDate),
      },
    },
    include: {
      recipe: {
        include: {
          ingredients: {
            include: { ingredient: true },
          },
        },
      },
    },
  });

  // Flatten and scale ingredients by servings
  const rawIngredients = meals.flatMap((meal) =>
    meal.recipe.ingredients.map((ri) => ({
      ingredientId: ri.ingredientId,
      name: ri.ingredient.name,
      amount: Number(ri.amount) * (meal.servings / meal.recipe.servings),
      unit: ri.unit,
      category: ri.ingredient.category,
    }))
  );

  // Aggregate same ingredients
  const aggregated = aggregateIngredients(rawIngredients);

  // Subtract pantry
  const pantry = await prisma.pantryItem.findMany({
    where: { familyId: user.familyId },
    select: { ingredientId: true },
  });
  const finalItems = subtractPantry(aggregated, pantry);

  // Create shopping list
  const list = await prisma.shoppingList.create({
    data: {
      name: parsed.data.name,
      startDate: new Date(parsed.data.startDate),
      endDate: new Date(parsed.data.endDate),
      familyId: user.familyId,
      items: {
        create: finalItems.map((item) => ({
          amount: item.amount,
          unit: item.unit as any,
          ingredientId: item.ingredientId,
        })),
      },
    },
    include: {
      items: { include: { ingredient: true } },
    },
  });

  return NextResponse.json(list, { status: 201 });
}
```

```typescript
// src/app/api/shopping/[id]/items/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { checkItemSchema } from "@/lib/validators";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  const { id } = await params;
  const body = await request.json();
  const parsed = checkItemSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  // Verify list belongs to family
  const list = await prisma.shoppingList.findFirst({
    where: { id, familyId: user.familyId },
  });
  if (!list) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const item = await prisma.shoppingItem.update({
    where: { id: parsed.data.itemId },
    data: { checked: parsed.data.checked },
  });

  return NextResponse.json(item);
}
```

- [ ] **Step 7: Create ShoppingListView component and page**

```tsx
// src/components/ShoppingListView.tsx
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

export function ShoppingListView() {
  const t = useTranslations("shopping");
  const tUnits = useTranslations("units");
  const [lists, setLists] = useState<any[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [generating, setGenerating] = useState(false);

  async function fetchLists() {
    const res = await fetch("/api/shopping");
    setLists(await res.json());
  }

  useEffect(() => {
    fetchLists();
  }, []);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!startDate || !endDate) return;
    setGenerating(true);
    await fetch("/api/shopping", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate, endDate, name: `Einkauf ${startDate}` }),
    });
    setGenerating(false);
    fetchLists();
  }

  async function toggleCheck(listId: string, itemId: string, checked: boolean) {
    await fetch(`/api/shopping/${listId}/items`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId, checked: !checked }),
    });
    fetchLists();
  }

  return (
    <div className="space-y-6">
      <form onSubmit={generate} className="flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-sm text-gray-500 mb-1">{t("from")}</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="border rounded-lg px-3 py-2"
          />
        </div>
        <div>
          <label className="block text-sm text-gray-500 mb-1">{t("to")}</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="border rounded-lg px-3 py-2"
          />
        </div>
        <button
          type="submit"
          disabled={generating}
          className="bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {generating ? "..." : t("generate")}
        </button>
      </form>

      {lists.map((list) => {
        const grouped = list.items.reduce((acc: Record<string, any[]>, item: any) => {
          const cat = item.ingredient.category;
          (acc[cat] ||= []).push(item);
          return acc;
        }, {});

        return (
          <div key={list.id} className="bg-white rounded-xl border p-4">
            <h3 className="font-semibold mb-3">{list.name}</h3>
            {Object.entries(grouped).map(([category, catItems]) => (
              <div key={category} className="mb-3">
                <h4 className="text-xs font-semibold text-gray-400 uppercase mb-1">
                  {category}
                </h4>
                {(catItems as any[]).map((item: any) => (
                  <label
                    key={item.id}
                    className="flex items-center gap-2 py-1 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() => toggleCheck(list.id, item.id, item.checked)}
                      className="rounded"
                    />
                    <span className={item.checked ? "line-through text-gray-400" : ""}>
                      {Number(item.amount).toFixed(
                        Number(item.amount) % 1 === 0 ? 0 : 1
                      )}{" "}
                      {tUnits(item.unit)} {item.ingredient.name}
                    </span>
                  </label>
                ))}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
```

```tsx
// src/app/[locale]/shopping/page.tsx
import { ShoppingListView } from "@/components/ShoppingListView";

export default function ShoppingPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Einkaufsliste</h1>
      <ShoppingListView />
    </div>
  );
}
```

- [ ] **Step 8: Verify shopping flow**

```bash
npm run dev
```

Add recipes to calendar, generate shopping list from date range, check off items.

- [ ] **Step 9: Commit**

```bash
git add .
git commit -m "feat: add shopping list generation from calendar with pantry subtraction"
```

---

## Task 11: AI Integration — Recipe Generation + Scanning + Suggestions

**Files:**
- Create: `src/lib/ai.ts`
- Create: `__tests__/lib/ai.test.ts`
- Create: `src/app/api/ai/generate/route.ts`, `src/app/api/ai/scan/route.ts`, `src/app/api/ai/suggest/route.ts`
- Create: `src/app/[locale]/suggestions/page.tsx`, `src/app/[locale]/recipes/scan/page.tsx`

- [ ] **Step 1: Write AI client with prompts**

```typescript
// src/lib/ai.ts
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();

export type GeneratedRecipe = {
  title: string;
  description: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  instructions: string[];
  ingredients: { name: string; amount: number; unit: string; category: string }[];
  tags: string[];
};

export async function generateRecipe(params: {
  cuisine?: string;
  preferences?: string;
  pantryIngredients?: string[];
  language: string;
}): Promise<GeneratedRecipe> {
  const pantryContext = params.pantryIngredients?.length
    ? `Available ingredients in pantry: ${params.pantryIngredients.join(", ")}.`
    : "";

  const response = await client.messages.create({
    model: "claude-sonnet-4-6-20250514",
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content: `Generate a recipe in ${params.language === "de" ? "German" : "English"}.
${params.cuisine ? `Cuisine: ${params.cuisine}` : ""}
${params.preferences ? `Preferences: ${params.preferences}` : ""}
${pantryContext}

Respond ONLY with a JSON object matching this exact schema (no markdown, no explanation):
{
  "title": "string",
  "description": "string",
  "servings": number,
  "prepTime": number (minutes),
  "cookTime": number (minutes),
  "instructions": ["step 1", "step 2", ...],
  "ingredients": [{"name": "string", "amount": number, "unit": "g|kg|ml|l|stueck|el|tl|prise|bund|dose|packung", "category": "string"}],
  "tags": ["tag1", "tag2"]
}`,
      },
    ],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  return JSON.parse(text);
}

export async function scanRecipeFromImage(
  imageBase64: string,
  mediaType: "image/jpeg" | "image/png" | "image/webp",
  language: string
): Promise<GeneratedRecipe> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6-20250514",
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: mediaType, data: imageBase64 },
          },
          {
            type: "text",
            text: `Extract the recipe from this image. Translate to ${language === "de" ? "German" : "English"} if needed.

Respond ONLY with a JSON object matching this exact schema (no markdown, no explanation):
{
  "title": "string",
  "description": "string",
  "servings": number,
  "prepTime": number (minutes, estimate if not shown),
  "cookTime": number (minutes, estimate if not shown),
  "instructions": ["step 1", "step 2", ...],
  "ingredients": [{"name": "string", "amount": number, "unit": "g|kg|ml|l|stueck|el|tl|prise|bund|dose|packung", "category": "string"}],
  "tags": ["tag1", "tag2"]
}`,
          },
        ],
      },
    ],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  return JSON.parse(text);
}
```

- [ ] **Step 2: Create AI API routes**

```typescript
// src/app/api/ai/generate/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireFamily } from "@/lib/auth-helpers";
import { generateRecipe } from "@/lib/ai";

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  const body = await request.json();

  const recipe = await generateRecipe({
    cuisine: body.cuisine,
    preferences: body.preferences,
    pantryIngredients: body.pantryIngredients,
    language: user.locale || "de",
  });

  return NextResponse.json(recipe);
}
```

```typescript
// src/app/api/ai/scan/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { scanRecipeFromImage } from "@/lib/ai";

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  const body = await request.json();

  if (!body.image || !body.mediaType) {
    return badRequest("image and mediaType required");
  }

  // Validate file type
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!allowedTypes.includes(body.mediaType)) {
    return badRequest("Only JPG, PNG, WebP allowed");
  }

  // Validate size (base64 is ~33% larger, so 5MB file = ~6.7MB base64)
  if (body.image.length > 7_000_000) {
    return badRequest("Image too large (max 5MB)");
  }

  const recipe = await scanRecipeFromImage(
    body.image,
    body.mediaType,
    user.locale || "de"
  );

  return NextResponse.json(recipe);
}
```

```typescript
// src/app/api/ai/suggest/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireFamily();

  // Get recipes not used recently in meal plans
  const recentMeals = await prisma.mealPlan.findMany({
    where: { familyId: user.familyId },
    orderBy: { date: "desc" },
    take: 14,
    select: { recipeId: true },
  });
  const recentRecipeIds = recentMeals.map((m) => m.recipeId);

  const suggestions = await prisma.recipe.findMany({
    where: {
      familyId: user.familyId,
      ...(recentRecipeIds.length > 0 && {
        id: { notIn: recentRecipeIds },
      }),
    },
    include: {
      tags: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
    },
    take: 5,
    orderBy: { updatedAt: "asc" },
  });

  return NextResponse.json(suggestions);
}
```

- [ ] **Step 3: Create suggestions page**

```tsx
// src/app/[locale]/suggestions/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RecipeCard } from "@/components/RecipeCard";
import { RecipeForm } from "@/components/RecipeForm";

export default function SuggestionsPage() {
  const t = useTranslations("suggestions");
  const router = useRouter();
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [generated, setGenerated] = useState<any>(null);
  const [cuisine, setCuisine] = useState("");
  const [preferences, setPreferences] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/ai/suggest")
      .then((r) => r.json())
      .then(setSuggestions);
  }, []);

  async function generateRecipe() {
    setLoading(true);
    const res = await fetch("/api/ai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cuisine, preferences }),
    });
    const data = await res.json();
    setGenerated(data);
    setLoading(false);
  }

  async function saveGenerated() {
    if (!generated) return;
    const res = await fetch("/api/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...generated, source: "ai_generated" }),
    });
    if (res.ok) {
      const recipe = await res.json();
      router.push(`/recipes/${recipe.id}`);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>

        {suggestions.length > 0 && (
          <div className="mb-8">
            <h2 className="text-lg font-semibold mb-3">{t("fromCollection")}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {suggestions.map((r) => (
                <RecipeCard
                  key={r.id}
                  recipe={r}
                  onToggleFavorite={() => {}}
                />
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-xl border p-6">
          <h2 className="text-lg font-semibold mb-4">{t("generateNew")}</h2>
          <div className="flex flex-wrap gap-4 mb-4">
            <input
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              placeholder={t("cuisine")}
              className="border rounded-lg px-4 py-2"
            />
            <input
              value={preferences}
              onChange={(e) => setPreferences(e.target.value)}
              placeholder={t("preferences")}
              className="border rounded-lg px-4 py-2 flex-1"
            />
            <button
              onClick={generateRecipe}
              disabled={loading}
              className="bg-indigo-600 text-white px-6 py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? "..." : t("generate")}
            </button>
          </div>

          {generated && (
            <div className="border-t pt-4 space-y-4">
              <h3 className="text-xl font-bold">{generated.title}</h3>
              <p className="text-gray-600">{generated.description}</p>
              <div>
                <h4 className="font-semibold mb-1">Zutaten</h4>
                <ul className="space-y-1">
                  {generated.ingredients?.map((ing: any, i: number) => (
                    <li key={i}>
                      {ing.amount} {ing.unit} {ing.name}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="font-semibold mb-1">Zubereitung</h4>
                <ol className="space-y-1 list-decimal list-inside">
                  {generated.instructions?.map((step: string, i: number) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={saveGenerated}
                  className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700"
                >
                  {t("save")}
                </button>
                <button
                  onClick={() => setGenerated(null)}
                  className="px-4 py-2 border rounded-lg hover:bg-gray-50"
                >
                  {t("discard")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Create scan recipe page**

```tsx
// src/app/[locale]/recipes/scan/page.tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RecipeForm } from "@/components/RecipeForm";

export default function ScanRecipePage() {
  const router = useRouter();
  const [scanned, setScanned] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setError("Nur JPG, PNG oder WebP erlaubt");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Bild zu groß (max. 5 MB)");
      return;
    }

    setLoading(true);
    setError("");

    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = (reader.result as string).split(",")[1];
      const res = await fetch("/api/ai/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: base64, mediaType: file.type }),
      });

      setLoading(false);
      if (res.ok) {
        const recipe = await res.json();
        setScanned(recipe);
      } else {
        setError("Fehler beim Scannen. Bitte versuche es erneut.");
      }
    };
    reader.readAsDataURL(file);
  }

  if (scanned) {
    return (
      <div>
        <h1 className="text-2xl font-bold mb-2">Gescanntes Rezept bearbeiten</h1>
        <p className="text-gray-500 mb-6">
          Überprüfe die erkannten Daten und speichere das Rezept.
        </p>
        <RecipeForm
          initial={{
            ...scanned,
            source: "scanned",
          }}
        />
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto text-center space-y-6 py-12">
      <h1 className="text-2xl font-bold">Rezept scannen</h1>
      <p className="text-gray-500">
        Fotografiere ein Rezept aus einem Buch, Magazin oder handgeschrieben.
        Claude erkennt die Zutaten und Schritte automatisch.
      </p>

      {error && <p className="text-red-500 text-sm">{error}</p>}

      <label className="block cursor-pointer">
        <div className="border-2 border-dashed border-gray-300 rounded-xl p-12 hover:border-indigo-400 transition-colors">
          {loading ? (
            <p className="text-gray-500">Wird gescannt...</p>
          ) : (
            <>
              <p className="text-4xl mb-2">📷</p>
              <p className="text-gray-500">Foto auswählen</p>
              <p className="text-xs text-gray-400 mt-1">JPG, PNG oder WebP, max. 5 MB</p>
            </>
          )}
        </div>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileSelect}
          className="hidden"
          disabled={loading}
        />
      </label>
    </div>
  );
}
```

- [ ] **Step 5: Verify AI features**

```bash
npm run dev
```

Test recipe generation with different cuisines. Test recipe scanning with a photo. Verify suggestions page shows recipes from collection.

Note: Requires `ANTHROPIC_API_KEY` in `.env`.

- [ ] **Step 6: Commit**

```bash
git add .
git commit -m "feat: add AI recipe generation, scanning, and smart suggestions"
```

---

## Task 12: Image Upload (R2)

**Files:**
- Create: `src/lib/r2.ts`
- Create: `src/app/api/upload/route.ts`
- Modify: `src/components/ImageUpload.tsx` (create)
- Modify: `src/components/RecipeForm.tsx` (integrate ImageUpload)

- [ ] **Step 1: Create R2 signed URL helper**

```typescript
// src/lib/r2.ts
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});

export async function getUploadUrl(key: string, contentType: string) {
  const command = new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME!,
    Key: key,
    ContentType: contentType,
  });

  const signedUrl = await getSignedUrl(r2, command, { expiresIn: 3600 });
  const publicUrl = `${process.env.R2_PUBLIC_URL}/${key}`;

  return { signedUrl, publicUrl };
}
```

- [ ] **Step 2: Create upload API route**

```typescript
// src/app/api/upload/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, badRequest } from "@/lib/auth-helpers";
import { getUploadUrl } from "@/lib/r2";
import { randomUUID } from "crypto";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_SIZE = 5 * 1024 * 1024;

export async function POST(request: NextRequest) {
  await requireAuth();
  const body = await request.json();

  if (!body.contentType || !ALLOWED_TYPES.includes(body.contentType)) {
    return badRequest("Only JPG, PNG, WebP allowed");
  }

  const ext = body.contentType.split("/")[1].replace("jpeg", "jpg");
  const key = `recipes/${randomUUID()}.${ext}`;

  const { signedUrl, publicUrl } = await getUploadUrl(key, body.contentType);

  return NextResponse.json({ signedUrl, publicUrl });
}
```

- [ ] **Step 3: Create ImageUpload component**

```tsx
// src/components/ImageUpload.tsx
"use client";

import { useState } from "react";

export function ImageUpload({
  value,
  onChange,
}: {
  value?: string;
  onChange: (url: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(value);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);

    // Get signed URL
    const res = await fetch("/api/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentType: file.type }),
    });
    const { signedUrl, publicUrl } = await res.json();

    // Upload directly to R2
    await fetch(signedUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type },
    });

    setPreview(publicUrl);
    onChange(publicUrl);
    setUploading(false);
  }

  return (
    <label className="block cursor-pointer">
      {preview ? (
        <div className="relative">
          <img src={preview} alt="" className="w-full h-48 object-cover rounded-lg" />
          <span className="absolute top-2 right-2 bg-white/80 px-2 py-1 rounded text-xs">
            Ändern
          </span>
        </div>
      ) : (
        <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-indigo-400 transition-colors">
          {uploading ? (
            <p className="text-gray-500">Wird hochgeladen...</p>
          ) : (
            <>
              <p className="text-2xl mb-1">📷</p>
              <p className="text-sm text-gray-500">Bild hochladen</p>
            </>
          )}
        </div>
      )}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFile}
        className="hidden"
        disabled={uploading}
      />
    </label>
  );
}
```

- [ ] **Step 4: Integrate ImageUpload into RecipeForm**

In `src/components/RecipeForm.tsx`, add the import and the ImageUpload field before the title field:

```tsx
import { ImageUpload } from "./ImageUpload";
```

Add before the title `<div>`:
```tsx
<div>
  <label className="block text-sm font-medium mb-1">Bild</label>
  <ImageUpload
    value={data.imageUrl}
    onChange={(url) => update("imageUrl", url)}
  />
</div>
```

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: add image upload via Cloudflare R2 with signed URLs"
```

---

## Task 13: Settings Page

**Files:**
- Create: `src/app/[locale]/settings/page.tsx`
- Create: `src/app/api/family/route.ts`, `src/app/api/family/invite/route.ts`

- [ ] **Step 1: Create settings page**

```tsx
// src/app/[locale]/settings/page.tsx
"use client";

import { useSession } from "next-auth/react";
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

export default function SettingsPage() {
  const t = useTranslations("settings");
  const { data: session } = useSession();
  const [members, setMembers] = useState<any[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteStatus, setInviteStatus] = useState("");

  useEffect(() => {
    fetch("/api/family")
      .then((r) => r.json())
      .then((data) => setMembers(data.members || []));
  }, []);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/family/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail }),
    });
    if (res.ok) {
      setInviteStatus("Einladung gesendet!");
      setInviteEmail("");
    } else {
      setInviteStatus("Fehler beim Einladen");
    }
  }

  return (
    <div className="max-w-lg space-y-8">
      <h1 className="text-2xl font-bold">{t("title")}</h1>

      <div className="bg-white rounded-xl border p-6 space-y-4">
        <h2 className="font-semibold">{t("profile")}</h2>
        <p className="text-gray-600">{session?.user?.name}</p>
        <p className="text-gray-400 text-sm">{session?.user?.email}</p>
      </div>

      <div className="bg-white rounded-xl border p-6 space-y-4">
        <h2 className="font-semibold">{t("language")}</h2>
        <LanguageSwitcher />
      </div>

      <div className="bg-white rounded-xl border p-6 space-y-4">
        <h2 className="font-semibold">{t("family")}</h2>
        <h3 className="text-sm text-gray-500">{t("members")}</h3>
        <ul className="space-y-1">
          {members.map((m: any) => (
            <li key={m.id} className="text-sm">
              {m.name} ({m.email})
            </li>
          ))}
        </ul>
        <form onSubmit={handleInvite} className="flex gap-2 pt-2">
          <input
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            type="email"
            placeholder="Email"
            className="flex-1 border rounded-lg px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-indigo-700"
          >
            {t("inviteMember")}
          </button>
        </form>
        {inviteStatus && (
          <p className="text-sm text-gray-500">{inviteStatus}</p>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create family API routes**

```typescript
// src/app/api/family/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireFamily();

  const family = await prisma.family.findUnique({
    where: { id: user.familyId },
    include: {
      users: { select: { id: true, name: true, email: true } },
    },
  });

  return NextResponse.json({ ...family, members: family?.users || [] });
}
```

```typescript
// src/app/api/family/invite/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, badRequest } from "@/lib/auth-helpers";
import { z } from "zod";

const inviteSchema = z.object({ email: z.string().email() });

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  const body = await request.json();
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) return badRequest("Valid email required");

  // Check if user exists
  const invitee = await prisma.user.findUnique({
    where: { email: parsed.data.email },
  });

  if (!invitee) {
    return badRequest("User not found. They need to register first.");
  }

  // Add to family
  await prisma.user.update({
    where: { id: invitee.id },
    data: { familyId: user.familyId },
  });

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 3: Commit**

```bash
git add .
git commit -m "feat: add settings page with family management and invite"
```

---

## Task 14: Seed Data — Sample Recipes

**Files:**
- Create: `prisma/seed.ts`
- Modify: `package.json` (add seed script)

- [ ] **Step 1: Create seed script with sample recipes**

```typescript
// prisma/seed.ts
import { PrismaClient } from "@prisma/client";
import bcryptjs from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcryptjs.hash("rezeptpasswort1", 12);

  const family = await prisma.family.create({
    data: { name: "Meine Familie" },
  });

  const user = await prisma.user.create({
    data: {
      email: "koch@example.com",
      name: "Florian",
      passwordHash,
      familyId: family.id,
    },
  });

  // Tags
  const tags = await Promise.all(
    ["schnell", "vegetarisch", "italienisch", "deutsch", "asiatisch", "gesund"].map(
      (name) => prisma.tag.create({ data: { name } })
    )
  );

  // Ingredients
  const ingredients = await Promise.all(
    [
      { name: "Spaghetti", category: "Nudeln" },
      { name: "Speck", category: "Fleisch" },
      { name: "Eier", category: "Eier" },
      { name: "Parmesan", category: "Milchprodukte" },
      { name: "Knoblauch", category: "Gemüse" },
      { name: "Olivenöl", category: "Öl" },
      { name: "Kartoffeln", category: "Gemüse" },
      { name: "Zwiebeln", category: "Gemüse" },
      { name: "Butter", category: "Milchprodukte" },
      { name: "Milch", category: "Milchprodukte" },
      { name: "Salz", category: "Gewürze" },
      { name: "Pfeffer", category: "Gewürze" },
    ].map((ing) => prisma.ingredient.create({ data: ing }))
  );

  const findIng = (name: string) => ingredients.find((i) => i.name === name)!;
  const findTag = (name: string) => tags.find((t) => t.name === name)!;

  // Recipe 1: Spaghetti Carbonara
  await prisma.recipe.create({
    data: {
      title: "Spaghetti Carbonara",
      description: "Klassische italienische Pasta mit Speck und Ei",
      servings: 4,
      prepTime: 10,
      cookTime: 15,
      instructions: [
        "Spaghetti in Salzwasser al dente kochen",
        "Speck in Würfel schneiden und in einer Pfanne knusprig braten",
        "Eier mit geriebenem Parmesan verquirlen, Salz und Pfeffer hinzufügen",
        "Spaghetti abgießen und sofort zum Speck geben",
        "Pfanne vom Herd nehmen, Ei-Käse-Mischung unterrühren",
        "Sofort servieren mit extra Parmesan",
      ],
      source: "manual",
      language: "de",
      createdById: user.id,
      familyId: family.id,
      tags: {
        create: [
          { tagId: findTag("italienisch").id },
          { tagId: findTag("schnell").id },
        ],
      },
      ingredients: {
        create: [
          { ingredientId: findIng("Spaghetti").id, amount: 400, unit: "g" },
          { ingredientId: findIng("Speck").id, amount: 200, unit: "g" },
          { ingredientId: findIng("Eier").id, amount: 4, unit: "stueck" },
          { ingredientId: findIng("Parmesan").id, amount: 100, unit: "g" },
          { ingredientId: findIng("Pfeffer").id, amount: 1, unit: "prise" },
        ],
      },
    },
  });

  // Recipe 2: Kartoffelpüree
  await prisma.recipe.create({
    data: {
      title: "Kartoffelpüree",
      description: "Cremiges Kartoffelpüree wie bei Oma",
      servings: 4,
      prepTime: 15,
      cookTime: 20,
      instructions: [
        "Kartoffeln schälen und in Stücke schneiden",
        "In Salzwasser weich kochen (ca. 20 Min.)",
        "Abgießen und zurück in den Topf geben",
        "Butter und warme Milch hinzufügen",
        "Mit dem Stampfer oder Mixer zu Püree verarbeiten",
        "Mit Salz, Pfeffer und Muskat abschmecken",
      ],
      source: "manual",
      language: "de",
      createdById: user.id,
      familyId: family.id,
      tags: {
        create: [
          { tagId: findTag("deutsch").id },
          { tagId: findTag("vegetarisch").id },
        ],
      },
      ingredients: {
        create: [
          { ingredientId: findIng("Kartoffeln").id, amount: 1, unit: "kg" },
          { ingredientId: findIng("Butter").id, amount: 50, unit: "g" },
          { ingredientId: findIng("Milch").id, amount: 200, unit: "ml" },
          { ingredientId: findIng("Salz").id, amount: 1, unit: "tl" },
          { ingredientId: findIng("Pfeffer").id, amount: 1, unit: "prise" },
        ],
      },
    },
  });

  console.log("Seed completed: 2 recipes, 1 user (koch@example.com / rezeptpasswort1)");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
```

- [ ] **Step 2: Add seed config to package.json**

Add to `package.json`:
```json
"prisma": {
  "seed": "npx tsx prisma/seed.ts"
}
```

- [ ] **Step 3: Run seed**

```bash
npm install -D tsx
npx prisma db seed
```

Expected: "Seed completed: 2 recipes, 1 user"

- [ ] **Step 4: Commit**

```bash
git add .
git commit -m "feat: add seed data with sample recipes"
```

---

## Task 15: Final Polish + Railway Deployment

**Files:**
- Verify: `Dockerfile`, `next.config.ts`
- Verify: all pages render without errors

- [ ] **Step 1: Run full test suite**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Step 2: Build the project**

```bash
npm run build
```

Expected: Build succeeds with no errors.

- [ ] **Step 3: Test the full flow manually**

```bash
npm run dev
```

1. Register new user → lands on dashboard
2. Create a recipe manually → shows on dashboard
3. Favorite a recipe → star toggles
4. Edit a recipe → changes persisted
5. Add recipe to calendar → shows in week view
6. Generate shopping list → ingredients aggregated
7. Add pantry items → re-generate shopping list shows subtraction
8. Generate AI recipe (requires `ANTHROPIC_API_KEY`) → preview → save
9. Scan recipe photo → extracted data shown → save
10. Switch language DE↔EN → all labels translate
11. Settings → view family members

- [ ] **Step 4: Commit any fixes**

```bash
git add .
git commit -m "fix: final polish and bug fixes"
```

- [ ] **Step 5: Deploy to Railway**

1. Push to GitHub
2. Create new Railway project
3. Add PostgreSQL addon
4. Connect GitHub repo
5. Set environment variables: `DATABASE_URL` (from Railway), `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `ANTHROPIC_API_KEY`, `R2_*` vars
6. Deploy

```bash
git remote add origin <github-url>
git push -u origin main
```

- [ ] **Step 6: Verify deployment**

Visit the Railway-provided URL, register, create a recipe, test all features.

- [ ] **Step 7: Final commit tag**

```bash
git tag v1.0.0
git push --tags
```

---

## Verification Checklist

- [ ] User can register and login
- [ ] Recipes: create, view, edit, delete, favorite
- [ ] Recipe scanning from photo works
- [ ] Calendar: assign recipes to week days, navigate weeks
- [ ] Shopping list: generate from calendar, pantry subtracted, check off items
- [ ] Pantry: add/remove items
- [ ] AI: generate new recipes, smart suggestions from collection
- [ ] i18n: DE↔EN switching works on all pages
- [ ] Image upload works
- [ ] Family invite works
- [ ] All tests pass
- [ ] Deploys successfully to Railway
