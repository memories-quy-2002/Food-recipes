import { Prisma } from '../../generated/prisma/client';

// Queries using this predicate alias the recipe table as r.
export const recipeVisibility = (userId?: number): Prisma.Sql => userId === undefined
  ? Prisma.sql`r.status = 'published'`
  : Prisma.sql`(r.status = 'published' OR r.user_id = ${userId})`;
