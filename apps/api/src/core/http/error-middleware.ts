// The last two middlewares: a JSON 404 for unknown routes, and the error handler that renders every
// error in the contract shape. Unknown errors become a 500 that hides the stack (logged instead).
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ZodIssue } from 'zod';
import { logger } from '../logger';
import { captureApiException } from '../observability/sentry';
import { AppError, Errors } from './errors';
import type { FieldErrors } from './errors';

/**
 * Zod's own wording ("Required", "Expected number, received nan") means nothing to a user. Only its default
 * messages are replaced; a message written in a schema is kept as it is.
 */
export function plainZodMessage(issue: ZodIssue): string {
  const m = issue.message;
  if (issue.code === 'invalid_type') {
    if (m === 'Required' || issue.received === 'undefined' || issue.received === 'null') {
      return m === 'Required' || m.startsWith('Expected ') ? 'This field is required.' : m;
    }
    if (!m.startsWith('Expected ')) return m;
    if (issue.expected === 'number' || issue.expected === 'integer') return 'Enter a number.';
    if (issue.expected === 'date') return 'Enter a valid date.';
    return 'This value is not in the right format.';
  }
  if (issue.code === 'too_small' && /^(String|Number|Array) must /.test(m)) {
    const min = Number(issue.minimum);
    if (issue.type === 'string') return min <= 1 ? 'This field is required.' : `Enter at least ${min} characters.`;
    if (issue.type === 'array') return `Add at least ${min} row${min === 1 ? '' : 's'}.`;
    return issue.inclusive ? `Enter a number of ${min} or more.` : `Enter a number greater than ${min}.`;
  }
  if (issue.code === 'too_big' && /^(String|Number|Array) must /.test(m)) {
    const max = Number(issue.maximum);
    if (issue.type === 'string') return `Use at most ${max} characters.`;
    if (issue.type === 'array') return `Use at most ${max} rows.`;
    return issue.inclusive ? `Enter a number of ${max} or less.` : `Enter a number smaller than ${max}.`;
  }
  if (issue.code === 'invalid_enum_value' && m.startsWith('Invalid enum value')) return 'Choose one of the options in the list.';
  if (issue.code === 'invalid_string') {
    if (m === 'Invalid uuid') return 'Choose a value from the list.';
    if (m === 'Invalid email') return 'Enter a valid email address, like name@company.com.';
    if (m === 'Invalid url') return 'Enter a valid web address.';
    if (m === 'Invalid') return 'This value is not in the right format.';
  }
  if (m === 'Invalid date') return 'Enter a valid date.';
  if (m === 'Invalid input') return 'This value is not in the right format.';
  return m;
}

export function zodToFieldErrors(error: ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) fields[key] = 'Unknown field.';
      continue;
    }
    const key = issue.path.length > 0 ? issue.path.join('.') : '_';
    fields[key] ??= plainZodMessage(issue);
  }
  return fields;
}

interface BodyParserError {
  type: string;
  status: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { type?: unknown }).type === 'string' &&
    typeof (err as { status?: unknown }).status === 'number'
  );
}

/** PostgreSQL refusals that mean "the request was wrong", not "the server broke". */
const DB_INPUT_ERRORS: Readonly<Record<string, string>> = {
  '22P02': 'A value is not in the right format.',
  '22007': 'Use a valid date.',
  '22008': 'Use a valid date.',
  '22003': 'A number is too large.',
  '22001': 'A value is too long.',
  '23502': 'A required value is missing.',
  '23503': 'A linked record does not exist.',
  '23514': 'A value is not allowed here.',
};

/** The PostgreSQL error code of a raw-query failure (Prisma P2010 wraps it in meta). */
function sqlStateOf(err: unknown): string | null {
  const e = err as { code?: unknown; meta?: { code?: unknown } } | null;
  if (!e || typeof e !== 'object') return null;
  if (e.code === 'P2010') return typeof e.meta?.code === 'string' ? e.meta.code : null;
  return typeof e.code === 'string' && /^\d{2}[0-9A-Z]{3}$/.test(e.code) ? e.code : null;
}

function toAppError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) return Errors.validation(zodToFieldErrors(err));
  if (isBodyParserError(err)) {
    if (err.type === 'entity.too.large') return Errors.payloadTooLarge();
    if (err.status >= 400 && err.status < 500) return Errors.badRequest('Malformed request body.');
  }
  const state = sqlStateOf(err);
  if (state === '23505') return Errors.conflict('This record already exists.');
  const message = state ? DB_INPUT_ERRORS[state] : undefined;
  if (message) {
    logger.warn({ err, sqlState: state }, 'Database refused the request values');
    return Errors.validation({ _: message });
  }
  return null;
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(Errors.notFound('Route not found.'));
};

export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  const appError = toAppError(err);
  const requestId = req.requestId ?? 'unknown';
  if (!appError) {
    logger.error({ err, requestId }, 'Unhandled error');
    captureApiException(err, req);
    if (process.env.DEBUG_UNHANDLED) console.error('UNHANDLED', err);
    res.status(500).json({
      error: { code: 'INTERNAL', message: 'Something went wrong.', status: 500, requestId },
    });
    return;
  }
  if (appError.headers) res.set(appError.headers);
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      status: appError.status,
      requestId,
      ...(appError.fields ? { fields: appError.fields } : {}),
    },
  });
};
