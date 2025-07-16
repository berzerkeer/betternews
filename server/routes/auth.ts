import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { asc, count, desc, sql } from "drizzle-orm";
import {
  and,
  eq,
  gte,
  ilike,
  inArray,
  like,
  lte,
  or,
} from "drizzle-orm/sql/expressions/conditions";

import { zValidator } from "@hono/zod-validator";
import { db } from "~/adapter.ts";
import type { Context } from "~/context.ts";
import { userTable } from "~/db/schemas/auth.ts";
import { commentsTable } from "~/db/schemas/comments.ts";
import { postsTable } from "~/db/schemas/posts.ts";
import { commentUpvotesTable, postUpvotesTable } from "~/db/schemas/upvotes.ts";
import { lucia } from "~/lucia.ts";
import { loggedIn } from "~/middleware/loggedIn.ts";
import { authRateLimit } from "~/middleware/rateLimit.ts";
import { generateId } from "lucia";
import postgres from "postgres";
import { z } from "zod";

import { loginSchema, type SuccessResponse } from "~/shared/types.ts";

const querySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.enum(["date", "points", "comments"]).default("date"),
  order: z.enum(["asc", "desc"]).default("desc"),
  minPoints: z.coerce.number().min(0).optional(),
  search: z.string().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});

type QueryFilter = z.infer<typeof querySchema>;

export const authRouter = new Hono<Context>()
  .post(
    "/signup",
    authRateLimit,
    zValidator("form", loginSchema),
    async (c) => {
      const { username, password } = c.req.valid("form");
      const passwordHash = await Bun.password.hash(password);
      const userId = generateId(15);

      try {
        await db.insert(userTable).values({
          id: userId,
          username,
          password_hash: passwordHash,
        });

        const session = await lucia.createSession(userId, { username });
        const sessionCookie = lucia.createSessionCookie(session.id).serialize();

        c.header("Set-Cookie", sessionCookie, { append: true });
        return c.json<SuccessResponse>(
          {
            success: true,
            message: "User created",
          },
          201,
        );
      } catch (error) {
        if (error instanceof postgres.PostgresError && error.code === "23505") {
          throw new HTTPException(409, { message: "Username already used" });
        }
        throw new HTTPException(500, { message: "Failed to create user" });
      }
    },
  )
  .post("/login", authRateLimit, zValidator("form", loginSchema), async (c) => {
    const { username, password } = c.req.valid("form");

    const [existingUser] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.username, username))
      .limit(1);

    if (!existingUser) {
      throw new HTTPException(401, {
        message: "Invalid credentials",
      });
    }

    const validPassword = await Bun.password.verify(
      password,
      existingUser.password_hash,
    );
    if (!validPassword) {
      throw new HTTPException(401, {
        message: "Invalid credentials",
      });
    }

    const session = await lucia.createSession(existingUser.id, { username });
    const sessionCookie = lucia.createSessionCookie(session.id).serialize();

    c.header("Set-Cookie", sessionCookie, { append: true });
    return c.json<SuccessResponse>(
      {
        success: true,
        message: "User logged in",
      },
      201,
    );
  })
  .get("/logout", async (c) => {
    const session = c.get("session");
    if (!session) {
      return c.redirect("/");
    }
    await lucia.invalidateSession(session.id);
    c.header("Set-Cookie", lucia.createBlankSessionCookie().serialize());
    return c.redirect("/");
  })
  .get("/user", loggedIn, async (c) => {
    const user = c.get("user")!;
    return c.json<SuccessResponse<{ username: string }>>({
      success: true,
      message: "User fetched",
      data: { username: (user as unknown as { username: string }).username },
    });
  })
  .get("/user/posts", loggedIn, zValidator("query", querySchema), async (c) => {
    const user = c.get("user")!;
    const filters = c.req.valid("query") as QueryFilter;

    // Build where conditions
    const whereConditions = [eq(postsTable.userId, user.id)];

    if (filters.startDate) {
      whereConditions.push(gte(postsTable.createdAt, filters.startDate));
    }
    if (filters.endDate) {
      whereConditions.push(lte(postsTable.createdAt, filters.endDate));
    }
    if (filters.minPoints) {
      whereConditions.push(gte(postsTable.points, filters.minPoints));
    }
    if (filters.search) {
      whereConditions.push(
        or(
          ilike(postsTable.title, `%${filters.search}%`),
          ilike(postsTable.content, `%${filters.search}%`)
        )!
      );
    }

    // Calculate total items for pagination
    const [{ value: totalItems }] = await db
      .select({ value: count() })
      .from(postsTable)
      .where(and(...whereConditions));

    // Determine sort column and order
    const sortColumn =
      filters.sortBy === "date"
        ? postsTable.createdAt
        : filters.sortBy === "points"
          ? postsTable.points
          : postsTable.commentCount;

    const orderFn = filters.order === "desc" ? desc : asc;

    // Get paginated posts with upvote status
    const offset = (filters.page - 1) * filters.limit;
    const posts = await db
      .select({
        id: postsTable.id,
        title: postsTable.title,
        content: postsTable.content,
        createdAt: postsTable.createdAt,
        points: postsTable.points,
        commentCount: postsTable.commentCount,
        url: postsTable.url,
        hasUpvoted: sql<boolean>`EXISTS (
          SELECT 1 FROM ${postUpvotesTable}
          WHERE ${postUpvotesTable.postId} = ${postsTable.id}
          AND ${postUpvotesTable.userId} = ${user.id}
        )`,
      })
      .from(postsTable)
      .where(and(...whereConditions))
      .orderBy(orderFn(sortColumn))
      .limit(filters.limit)
      .offset(offset);

    const totalPages = Math.ceil(totalItems / filters.limit);

    return c.json({
      success: true as const,
      message: "User posts fetched",
      data: {
        items: posts,
        pagination: {
          page: filters.page,
          totalPages,
          totalItems,
          hasMore: filters.page < totalPages,
        },
      },
    });
  })
  .get(
    "/user/comments",
    loggedIn,
    zValidator("query", querySchema),
    async (c) => {
      const user = c.get("user")!;
      const filters = c.req.valid("query") as QueryFilter;

      // Build where conditions
      const whereConditions = [eq(commentsTable.userId, user.id)];

      if (filters.startDate) {
        whereConditions.push(gte(commentsTable.createdAt, filters.startDate));
      }
      if (filters.endDate) {
        whereConditions.push(lte(commentsTable.createdAt, filters.endDate));
      }
      if (filters.minPoints) {
        whereConditions.push(gte(commentsTable.points, filters.minPoints));
      }
      if (filters.search) {
        whereConditions.push(
          like(commentsTable.content, `%${filters.search}%`),
        );
      }

      // Calculate total items for pagination
      const [{ value: totalItems }] = await db
        .select({ value: count() })
        .from(commentsTable)
        .where(and(...whereConditions));

      // Determine sort column and order
      const sortColumn =
        filters.sortBy === "date"
          ? commentsTable.createdAt
          : filters.sortBy === "points"
            ? commentsTable.points
            : commentsTable.commentCount;

      const orderFn = filters.order === "desc" ? desc : asc;

      // Get paginated comments with context
      const offset = (filters.page - 1) * filters.limit;
      const comments = await db
        .select({
          comment: {
            id: commentsTable.id,
            content: commentsTable.content,
            createdAt: commentsTable.createdAt,
            points: commentsTable.points,
            postId: commentsTable.postId,
            depth: commentsTable.depth,
            commentCount: commentsTable.commentCount,
            parentCommentId: commentsTable.parentCommentId,
            hasUpvoted: sql<boolean>`EXISTS (
            SELECT 1 FROM ${commentUpvotesTable}
            WHERE ${commentUpvotesTable.commentId} = ${commentsTable.id}
            AND ${commentUpvotesTable.userId} = ${user.id}
          )`,
          },
          post: {
            id: postsTable.id,
            title: postsTable.title,
            authorId: postsTable.userId,
          },
        })
        .from(commentsTable)
        .leftJoin(postsTable, eq(commentsTable.postId, postsTable.id))
        .where(and(...whereConditions))
        .orderBy(orderFn(sortColumn))
        .limit(filters.limit)
        .offset(offset);

      // Fetch parent comments for context if they exist
      const parentCommentIds = comments
        .map((c) => c.comment.parentCommentId)
        .filter((id): id is number => id !== null);

      const parentComments =
        parentCommentIds.length > 0
          ? await db
              .select({
                id: commentsTable.id,
                content: commentsTable.content,
                userId: commentsTable.userId,
              })
              .from(commentsTable)
              .where(inArray(commentsTable.id, parentCommentIds))
          : [];

      const parentCommentsMap = new Map(
        parentComments.map((comment) => [comment.id, comment]),
      );

      // Fetch post authors
      const postAuthorIds = [
        ...new Set(comments.map((c) => c.post?.authorId).filter((id): id is string => Boolean(id))),
      ];
      const postAuthors =
        postAuthorIds.length > 0
          ? await db
              .select({
                id: userTable.id,
                username: userTable.username,
              })
              .from(userTable)
              .where(inArray(userTable.id, postAuthorIds))
          : [];

      const postAuthorsMap = new Map(
        postAuthors.map((author) => [author.id, author]),
      );

      const commentsWithContext = comments.map(({ comment, post }) => ({
        ...comment,
        parentComment: comment.parentCommentId
          ? parentCommentsMap.get(comment.parentCommentId)
          : null,
        post: post
          ? {
              ...post,
              author: post.authorId
                ? postAuthorsMap.get(post.authorId)
                : undefined,
            }
          : null,
      }));

      const totalPages = Math.ceil(totalItems / filters.limit);

      return c.json({
        success: true as const,
        message: "User comments fetched",
        data: {
          items: commentsWithContext,
          pagination: {
            page: filters.page,
            totalPages,
            totalItems,
            hasMore: filters.page < totalPages,
          },
        },
      });
    },
  );
