import type { ExecutionLogEntry, ExecutionLogger } from "./execution.types.js";

export class ConsoleExecutionLogger implements ExecutionLogger {
  public log(entry: ExecutionLogEntry): void {
    console.log(JSON.stringify(entry));
  }
}

export class NoopExecutionLogger implements ExecutionLogger {
  public log(_entry: ExecutionLogEntry): void {
    // Intentionally silent
  }
}
