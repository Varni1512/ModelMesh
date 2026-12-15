import type { NextFunction, Request, Response } from "express";
import { AppError, NotFoundError } from "../utils/errors.js";

interface JsonSyntaxError extends SyntaxError {
  status?: number;
  type?: string;
}

function isMalformedJsonError(error: unknown): error is JsonSyntaxError {
  return (
    error instanceof SyntaxError &&
    "status" in error &&
    (error as JsonSyntaxError).status === 400
  );
}

export function notFoundHandler(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found.`));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (isMalformedJsonError(err)) {
    res.status(400).json({
      success: false,
      error: {
        code: "INVALID_JSON",
        message: "Malformed JSON request body.",
      },
    });
    return;
  }

  const safeMessage =
    err instanceof Error ? err.message : "Unknown internal error";
  console.error(`[ModelMesh] Unhandled error: ${safeMessage}`);

  res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred.",
    },
  });
}
