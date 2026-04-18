# Rezept-App — Design Spec

## Overview

Family recipe management app with meal planning, shopping lists, AI-powered recipe suggestions, and recipe scanning. Deployed on Railway as a Next.js monolith with PostgreSQL.

**Users:** Small family group sharing recipes, calendar, and shopping lists.
**Languages:** German + English (i18n via next-intl).

## Tech Stack

| Component | Technology |
|---|---|
| Framework | Next.js 15 (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS |
| ORM | Prisma |
| Database | PostgreSQL (Railway Add-on) |
| Auth | NextAuth.js (Email + Password) |
| AI | Claude API (Anthropic) — claude-sonnet-4-6 |
| Image Storage | Cloudflare R2 (S3-compatible, free egress) |
| i18n | next-intl |
| Deployment | Railway (1 service + 1 DB) |

## Architecture

```
┌─────────────────────────────────────────┐
│           Railway Service               │
│  ┌─────────────┐  ┌──────────────────┐  │
│  │  Next.js    │  │  API Routes      │  │
│  │  Frontend   │  │  /api/recipes     │  │
│  │  React +    │  │  /api/calendar    │  │
│  │  Tailwind   │  │  /api/shopping    │  │
│  │  next-intl  │  │  /api/ai          │  │
│  │             │  │  /api/pantry      │  │
│  └─────────────┘  └──────────────────┘  │
│  ┌─────────────┐  ┌──────────────────┐  │
│  │  NextAuth   │  │  Prisma ORM      │  │
│  └─────────────┘  └──────────────────┘  │
└────────────────────┬────────────────────┘
                     │
        ┌────────────┼────────────┐
        ▼            ▼            ▼
   PostgreSQL   Claude API   Cloudflare R2
   (Railway)    (Anthropic)  (Images)
```

## Data Model

### User
- `id` (UUID), `email`, `name`, `passwordHash`
- `familyId` → Family
- `locale` (de/en)

### Family
- `id` (UUID), `name`
- Groups users who share recipes, calendar, and pantry

### Recipe
- `id` (UUID), `title`, `description`, `servings`, `prepTime`, `cookTime`
- `instructions` (JSON array of steps)
- `imageUrl` (optional — Cloudflare R2)
- `source` — enum: `manual`, `ai_generated`, `scanned`
- `language` (de/en)
- `createdById` → User
- `familyId` → Family

### Tag
- `id`, `name` (e.g. "vegetarisch", "schnell", "italienisch")
- Many-to-many with Recipe via `RecipeTag`

### Ingredient
- `id`, `name`, `category` (Obst, Gemüse, Milch, Fleisch, Gewürze, etc.)
- Normalized — shared across recipes for shopping list aggregation

### RecipeIngredient
- `recipeId` → Recipe, `ingredientId` → Ingredient
- `amount` (Decimal), `unit` (enum: g, kg, ml, l, Stück, EL, TL, Prise, Bund, Dose, Packung)

### UserFavorite
- `userId` → User, `recipeId` → Recipe
- Unique constraint on (userId, recipeId)

### MealPlan
- `id`, `date`, `mealType` (enum: breakfast, lunch, dinner, snack)
- `recipeId` → Recipe, `userId` → User
- `servings` (adjustable per plan entry)
- `familyId` → Family

### ShoppingList
- `id`, `name`, `startDate`, `endDate`
- `familyId` → Family
- Auto-generated from MealPlan entries for a date range

### ShoppingItem
- `shoppingListId` → ShoppingList
- `ingredientId` → Ingredient
- `amount` (Decimal), `unit`
- `checked` (Boolean — check off in store)

### PantryItem
- `familyId` → Family, `ingredientId` → Ingredient
- `amount` (Decimal, optional), `unit` (optional)
- Items you already have at home — subtracted from shopping lists

## Pages & Features

### Dashboard (`/`)
- Recipe card grid with images, title, tags
- Search bar (full-text search on title + description)
- Filter: tags, favorites only, source (manual/AI/scanned)
- Quick actions: add recipe, scan recipe, AI suggestion

### Recipe Detail (`/recipes/[id]`)
- Full recipe with image, ingredients, step-by-step instructions
- Adjust servings (recalculates ingredient amounts)
- Favorite toggle (star)
- "Add to calendar" action
- Edit / delete buttons (owner or family member)

### Create/Edit Recipe (`/recipes/new`, `/recipes/[id]/edit`)
- Form: title, description, servings, prep/cook time
- Tag selection (multi-select from existing + create new)
- Ingredient list builder (ingredient name, amount, unit)
- Instruction step editor (ordered list, add/remove/reorder)
- Image upload (drag & drop or click)

### Scan Recipe (`/recipes/scan`)
- Upload photo of a recipe (book, magazine, handwritten)
- Claude Vision API extracts: title, ingredients (with amounts), instructions
- User reviews and edits the extracted data before saving
- Saved with `source: scanned`

### Calendar (`/calendar`)
- Week view (default) with day columns
- Each cell shows meal type slots (breakfast, lunch, dinner, snack)
- Assign recipes: click slot → search/select recipe
- Show recipe thumbnail + title in each slot
- Navigate weeks (previous/next)

### Shopping List (`/shopping`)
- Generate from calendar: select date range → aggregates all ingredients
- Subtracts pantry items automatically
- Group by ingredient category (Obst, Gemüse, Milch, etc.)
- Check off items (persisted)
- Manual add/remove items
- Share view (mobile-friendly for in-store use)

### AI Suggestions (`/suggestions`)
- **From collection:** Random or filtered suggestions from own recipes (by tag, season, unused recently)
- **Generate new:** Prompt Claude with preferences (cuisine, dietary restrictions, available ingredients from pantry) → generates full recipe
- Preview generated recipe → save to collection or discard

### Pantry (`/pantry`)
- List of ingredients marked as "available at home"
- Add/remove items, optional amounts
- Used by shopping list to subtract what you already have

### Settings (`/settings`)
- Language toggle (DE/EN)
- Profile (name, email, password change)
- Family management (invite member via email, view members)

## AI Integration (Claude API)

### Recipe Generation
- Prompt: user provides preferences (cuisine type, dietary needs, ingredient preferences)
- Claude generates: title, description, servings, ingredients with amounts, step-by-step instructions
- Response parsed into Recipe schema → user reviews → save

### Recipe Scanning (Vision)
- User uploads photo → sent to Claude with vision capability
- Prompt instructs to extract structured recipe data
- Returns: title, ingredients (name, amount, unit), instructions as steps
- User reviews extracted data in edit form → save

### Smart Suggestions
- Query user's recipe collection for variety (least recently used, seasonal tags)
- Optionally ask Claude for creative suggestions based on pantry contents

## Auth & Family Sharing

- NextAuth.js with Credentials provider (email + password)
- New user creates or joins a Family (invite via email link)
- All family members share: recipes, calendar, shopping lists, pantry
- No complex permissions — family = full shared access
- Additional auth providers (Google, Magic Link) can be added later

## Security

### Authentication
- Passwords hashed with **bcrypt** (min. 12 characters enforced)
- Sessions via **JWT in HttpOnly cookie** (no LocalStorage)
- CSRF protection built into NextAuth

### Authorization
- Every API route checks session + family membership
- Prisma queries always filter by `familyId` — no cross-family data leaks
- Middleware protects all routes except `/login` and `/register`

### API Security
- **Rate limiting** on AI endpoints (Claude API cost protection)
- **Input validation** with Zod schemas on all API routes
- SQL injection prevented by Prisma (parameterized queries)
- XSS prevented by React's default escaping

### Image Upload
- File type validation (JPG, PNG, WebP only)
- Size limit: max 5 MB
- Upload via **signed URL** (server generates, client uploads directly to R2)

### Deployment
- HTTPS enforced (Railway default)
- All secrets in environment variables (never in code)
- `NEXTAUTH_SECRET` as strong random key

## i18n Strategy

- next-intl with JSON message files (`messages/de.json`, `messages/en.json`)
- URL prefix: `/de/...`, `/en/...` with middleware redirect
- Recipes stored with their original language
- AI-generated recipes requested in user's current locale

## Deployment on Railway

- **Service:** Next.js app (Dockerfile or Nixpacks auto-detect)
- **Database:** PostgreSQL add-on (auto-provisioned, `DATABASE_URL` env var)
- **Environment variables:** `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `ANTHROPIC_API_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`
- Prisma migrations run on deploy via build command
