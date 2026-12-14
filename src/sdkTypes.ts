import type * as zod from "zod";

export interface RunRecord {
  workflowId: string;
  status: string;
  input: unknown;
  output: unknown;
}

export interface WorkflowContext {
  runId: string;
  artifactDir: string;
  signal: AbortSignal;
  previousOutput: unknown | null;
  step(message: string, progress?: number, data?: unknown): Promise<void>;
  event(type: string, message: string, data?: unknown): Promise<void>;
  updateOutput(output: unknown): Promise<void>;
  isPauseRequested(): boolean;
  pauseIfRequested(message: string, data?: unknown): Promise<void>;
  waitForManualAction(message: string, data?: unknown): Promise<void>;
  addArtifact(input: {
    kind: "image" | "json";
    name: string;
    path: string;
    mimeType?: string | null;
    metadata?: unknown;
  }): Promise<{ id: string }>;
}

export interface WorkflowDefinition<TInput = unknown, TOutput = unknown> {
  manifest: {
    id: string;
    title: string;
    description: string;
    category: "chatgpt";
    version: string;
    concurrency: number;
    requiresBrowser: boolean;
    targetUrl?: string;
    outputKinds: Array<"image" | "json">;
    inputFields: Array<{
      name: string;
      label: string;
      type: "text" | "textarea" | "fileList" | "json" | "number" | "checkbox" | "select" | "stringList";
      required?: boolean;
      placeholder?: string;
      defaultValue?: unknown;
      help?: string;
      options?: Array<{ label: string; value: string }>;
      fileValue?: "array" | "single";
      maxFiles?: number;
      filePickerTitle?: string;
      fileFilters?: Array<{ name: string; extensions: string[] }>;
      group?: string;
    }>;
  };
  inputSchema: zod.ZodType<TInput, zod.ZodTypeDef, unknown>;
  outputSchema: zod.ZodType<TOutput, zod.ZodTypeDef, unknown>;
  canResumeFailedRun?(run: RunRecord): boolean;
  run(input: TInput, ctx: WorkflowContext): Promise<TOutput>;
}

export interface ManualTab {
  show(materials: { text: string; files: string[] }): void;
  chooseImage(): Promise<string | undefined>;
  close(): Promise<void>;
}

export interface WorkflowSdk {
  schema: { z: typeof zod.z };
  browser: {
    openManualTab(options: { runId: string; workflowId: string; signal: AbortSignal; url: string }): Promise<ManualTab>;
  };
  files: { writeJson(path: string, value: unknown): void };
}
