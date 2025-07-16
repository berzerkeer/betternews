import { z } from "zod";

export interface SuccessResponse<T = undefined> {
  success: true;
  message: string;
  data?: T;
}

export const loginSchema = z.object({
  username: z.string().min(3).max(20),
  password: z.string().min(6),
});

export const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
});

export const dateFilterSchema = z.object({
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});

export const contentFilterSchema = z.object({
  sortBy: z.enum(['date', 'points', 'comments']).default('date'),
  order: z.enum(['asc', 'desc']).default('desc'),
  minPoints: z.coerce.number().min(0).optional(),
  search: z.string().optional(),
}).merge(paginationSchema).merge(dateFilterSchema);

export type ContentFilter = z.infer<typeof contentFilterSchema>;

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    totalPages: number;
    totalItems: number;
    hasMore: boolean;
  };
} 