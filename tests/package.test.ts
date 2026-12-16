import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import type { WorkflowDefinition } from "../src/sdkTypes";

it("loads the ChatGPT workflow package with prompt, image transform, and image sequence workflows", () => {
  const plugin = require("../plugin.json");
  const definitions = require("../" + plugin.entrypoint).createWorkflows({ schema: { z }, browser: {}, files: {} });
  const registrations: { definition: WorkflowDefinition }[] = definitions.map((definition: WorkflowDefinition) => ({ definition }));
  expect(definitions.map((workflow: WorkflowDefinition) => workflow.manifest.id)).toEqual(plugin.workflows);
  for (const workflow of definitions) expect(workflow.manifest.version).toBe(plugin.version);
  expect(plugin.version).toBe(require("../package.json").version);
  expect(plugin).toMatchObject({
    id: "navoke.chatgpt",
    pluginApiVersion: "2"
  });
  expect(registrations.map((registration) => registration.definition.manifest.id)).toEqual([
    "navoke.chatgpt.extension-image-transform",
    "navoke.chatgpt.extension-image-sequence",
    "navoke.chatgpt.extension-image-prompt",
    "navoke.chatgpt.extension-image-prompt-transform"
  ]);
  const workflow = registrations
    .find((registration) => registration.definition.manifest.id === "navoke.chatgpt.extension-image-transform")!.definition;
  const sequenceWorkflow = registrations
    .find((registration) => registration.definition.manifest.id === "navoke.chatgpt.extension-image-sequence")!.definition;
  const promptWorkflow = registrations
    .find((registration) => registration.definition.manifest.id === "navoke.chatgpt.extension-image-prompt")!.definition;
  const imagePromptWorkflow = registrations
    .find((registration) => registration.definition.manifest.id === "navoke.chatgpt.extension-image-prompt-transform")!.definition;
  expect(workflow.inputSchema.safeParse({ referenceImages: [], subjectImages: [], masterPrompt: "" }).success).toBe(false);
  expect(
    workflow.inputSchema.safeParse({
      referenceImages: [],
      subjectImages: ["C:\\tmp\\subject.png"],
      masterPrompt: "Respond with READY.",
      subjectInstruction: "",
    }).success
  ).toBe(true);
  expect(sequenceWorkflow.inputSchema.safeParse({ sourceImages: [], prompts: ["Back"] }).success).toBe(false);
  expect(sequenceWorkflow.inputSchema.safeParse({ sourceImages: ["C:\\tmp\\one.png", "C:\\tmp\\two.png"], prompts: ["Back"] }).success).toBe(false);
  expect(sequenceWorkflow.inputSchema.safeParse({ sourceImages: ["C:\\tmp\\one.png"], prompts: ["", "   "] }).success).toBe(false);
  expect(
    sequenceWorkflow.inputSchema.safeParse({
      sourceImages: ["C:\\tmp\\one.png"],
      prompts: ["  Back view  ", "Side view"],
      masterPrompt: "",
    }).success
  ).toBe(true);
  expect(promptWorkflow.inputSchema.safeParse({ prompt: "" }).success).toBe(false);
  expect(
    promptWorkflow.inputSchema.safeParse({
      prompt: "Generate a small brass key on a white background.",
    }).success
  ).toBe(true);
  expect(imagePromptWorkflow.inputSchema.safeParse({ image: "", prompt: "Remove the background." }).success).toBe(false);
  expect(imagePromptWorkflow.inputSchema.safeParse({ image: "C:\\tmp\\source.png", prompt: "" }).success).toBe(false);
  expect(
    imagePromptWorkflow.inputSchema.safeParse({
      image: "C:\\tmp\\source.png",
      prompt: "Remove the background.",
    }).success
  ).toBe(true);
});

it("ships a usable agent guide with valid inputs for every workflow", () => {
  const plugin = require("../plugin.json");
  const workflows: WorkflowDefinition[] = require("../" + plugin.entrypoint).createWorkflows({ schema: { z } });
  expect(Object.keys(plugin.agentInstructions).sort()).toEqual([...plugin.workflows].sort());
  for (const workflow of workflows) {
    const id = workflow.manifest.id;
    const file = plugin.agentInstructions[id];
    const guide = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    expect(Buffer.byteLength(guide)).toBeLessThanOrEqual(65536);
    const examples = [...guide.matchAll(/```json\s+([\s\S]+?)```/g)];
    expect(examples.length, file).toBeGreaterThan(0);
    for (const [, example] of examples) {
      const input = JSON.parse(example);
      const parsed = workflow.inputSchema.parse(input);
      expect(parsed, file).toMatchObject(input);
    }
    expect(guide).toContain("manual");
    expect(guide).toContain("separately billed");
    if (id.endsWith("image-prompt-transform")) expect(guide).toContain("same original");
  }
});
