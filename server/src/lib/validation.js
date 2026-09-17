import { z } from 'zod';
import { badRequest } from './httpError.js';

// Shared zod building blocks for request validation.

export const id = z.coerce.number().int().positive();

/** Parses req.params.id, rejecting "abc" or "-1" with a 400 before any SQL runs. */
export function parseId(value) {
  const result = id.safeParse(value);
  if (!result.success) throw badRequest('Invalid id.');
  return result.data;
}

// Money from a form arrives as a number or numeric string; allow at most 2 decimals.
export const money = z.coerce
  .number()
  .nonnegative()
  .max(9_999_999_999.99)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Use at most 2 decimal places.');

export const positiveMoney = money.refine((n) => n > 0, 'Must be greater than 0.');

export const isoDate = z.iso.date();

export const text = (max = 500) => z.string().trim().max(max);
