import fs from "node:fs";
import { z } from "zod";
import type { WorkflowSdk } from "../src/sdkTypes";

export function createWorkflowSdk(): WorkflowSdk {
  // Each workflow test supplies its own browser before running the workflow.
  const unavailable = (): never => { throw new Error("Unexpected browser operation"); };
  return {
    schema: { z },
    sleep: async () => undefined,
    extension: { browser: {
      findCompatibleClientForTarget: unavailable, ensureRoutedTab: unavailable,
      openTab: unavailable, openWindow: unavailable, closeTab: unavailable,
      focusTarget: unavailable, stageFiles: unavailable, executeCommand: unavailable,
      inspect: unavailable, action: unavailable, wait: unavailable, extract: unavailable
    } },
    files: {
      inferMimeType: file => /\.png$/i.test(file) ? "image/png" : "image/jpeg",
      writeJson: (file, value) => fs.writeFileSync(file, JSON.stringify(value))
    }
  };
}
