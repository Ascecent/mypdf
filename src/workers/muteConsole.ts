// Engine libraries write freely to the console, and their output can include
// document details. Import this first in every engine worker.
const noop = () => {};
for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
  console[method] = noop;
}
