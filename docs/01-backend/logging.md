# Structured Logging

Use injected Nest/Pino loggers and request context. Never use `console.*`. Log event names and
structured fields that support operations; do not concatenate unbounded objects into messages.

Redact or omit authorization headers, cookies, passwords, tokens, secret keys, raw personal data,
and database connection strings. Errors sent to clients remain safe; internal errors may be logged
only through the configured redaction policy.

Every HTTP request has two identifiers:

- `x-request-id` identifies one API hop. A safe caller value is preserved; otherwise the API creates
  a UUID.
- `x-correlation-id` connects a workflow across API calls, queues, workers, and downstream services.
  A safe caller value is preserved; otherwise it defaults to the request ID.

Both values are returned as response headers, placed on the Express request, stored in asynchronous
request context, included in structured request logs, and emitted in every error response. Allowed
caller values contain only letters, numbers, `.`, `_`, `:`, or `-` and are at most 128 characters;
unsafe values are replaced. Future queue producers copy the correlation ID into job metadata and
workers restore it before logging or calling downstream systems.

Unexpected exceptions are also sent to Sentry when explicitly enabled. Sentry event processing
removes request bodies, cookies, query strings, sensitive headers, email, username, and IP address;
request and correlation IDs are retained as tags. Structured application logging remains the local
source of operational detail and follows the same secret-redaction policy.

Every worker entrypoint (`mail-worker`, `file-worker`, `outbox-worker`, `maintenance-worker`) creates
its application context through `createWorkerContext` (`src/core/worker/worker-bootstrap.ts`). It
buffers Nest logs only until the same pino logger the API uses is installed with `useLogger`, then
flushes them, so worker events such as outbox deferrals and heartbeat warnings reach stdout. A new
worker entrypoint must use this helper instead of calling `NestFactory` directly.

API bootstrap emits an `API listening` event with the bind host, port, and local health-check URLs.
Bootstrap failures emit `API failed to start` with the safe error type, message, error code, syscall,
address, and port when provided. For example, an `EADDRINUSE` failure identifies the occupied port
instead of reducing the diagnosis to a generic startup message.

**Navigation:** [Previous: Internationalization Standard](internationalization.md) | [Documentation Index](../README.md) | [Next: Feature Module Architecture](module-architecture.md)
