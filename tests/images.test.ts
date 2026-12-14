import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import path from "node:path";
import fs from "node:fs";
import { createWorkflows } from "../src";
import type { WorkflowContext } from "../src/sdkTypes";

const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
const tab = { show: vi.fn(), close: vi.fn(), chooseImage: vi.fn() };
const openManualTab = vi.fn(async () => tab);
const workflows = createWorkflows({
  schema: { z }, browser: { openManualTab },
  files: { writeJson: (file, value) => fs.writeFileSync(file, JSON.stringify(value)) }
});
const send = vi.fn(async (_url: string, _options: RequestInit) =>
  Response.json({ data: [{ b64_json: image.toString("base64") }] }));
let ctx: WorkflowContext;
let source: string;
let saved: any;
let abort: AbortController;
const inputs = () => [
  { subjectImages: [source, source], referenceImages: [source], masterPrompt: "Setup", subjectInstruction: "Draw" },
  { sourceImages: [source], masterPrompt: "Setup", masterPromptSuffix: "Suffix", prompts: ["Back", "Side"] },
  { prompt: "Draw" },
  { image: source, prompt: "Draw" }
];
const run = async (index: number, mode = "manual") => {
  const workflow = workflows[index];
  const input = workflow.inputSchema.parse({ ...inputs()[index], extensionTab: { mode: "any" }, selectors: {}, mode });
  return workflow.outputSchema.parse(await workflow.run(input, ctx)) as any;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", send);
  vi.stubEnv("OPENAI_API_KEY", "fake-test-only");
  fs.mkdirSync(".tmp", { recursive: true });
  const root = fs.mkdtempSync(path.resolve(".tmp/workflow-"));
  source = path.join(root, "source.png");
  fs.writeFileSync(source, image);
  tab.chooseImage.mockResolvedValue(source);
  abort = new AbortController();
  let next = 0;
  saved = null;
  ctx = {
    runId: "test", artifactDir: root, signal: abort.signal, previousOutput: null,
    updateOutput: vi.fn(async output => { saved = structuredClone(output); }),
    addArtifact: vi.fn(async () => ({ id: String(++next) })),
    step: vi.fn(), event: vi.fn(), pauseIfRequested: vi.fn(), isPauseRequested: () => false,
    waitForManualAction: vi.fn()
  };
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

for (const [index, workflow] of workflows.entries()) {
  const count = index < 2 ? 2 : 1;
  it("imports manual results for " + workflow.manifest.id, async () => {
    tab.chooseImage.mockResolvedValueOnce(undefined);
    const result = await run(index);
    expect(openManualTab).toHaveBeenCalledWith(expect.objectContaining({ url: "https://chatgpt.com/", workflowId: workflow.manifest.id }));
    expect(tab.chooseImage).toHaveBeenCalledTimes(count + 1);
    expect(tab.close).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
    expect(result.artifactIds).toHaveLength(count + 1);
    expect(result.presentation.groups).toBeTruthy();
    if (index === 1) expect(saved.checkpoint.outputMappings[1].inputImage).toBe(saved.checkpoint.outputMappings[0].outputPath);
  });
  it("calls the official API once per output for " + workflow.manifest.id, async () => {
    const result = await run(index, "api");
    expect(result.artifactIds).toHaveLength(count + 1);
    expect(openManualTab).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(count);
    const [url, options] = send.mock.calls[0];
    expect(options.body instanceof FormData ? options.body.get("model") : JSON.parse(String(options.body)).model)
      .toBe("gpt-image-2.6-sunburst");
    expect(url).toBe("https://api.openai.com/v1/images/" + (index === 2 ? "generations" : "edits"));
    if (index === 2) expect(JSON.parse(String(options.body)).prompt).toBe("Draw");
    else {
      const body = options.body as FormData;
      expect(body.getAll("image[]")).toHaveLength(index === 0 ? 2 : 1);
      if (index === 1) {
        expect(body.get("prompt")).toBe("Setup\n\nSuffix\n\nBack");
        expect(((send.mock.calls[1][1].body as FormData).get("image[]") as File).name)
          .toBe(path.basename(saved.checkpoint.outputMappings[0].outputPath));
      }
    }
    expect(JSON.stringify(saved)).not.toContain("fake-test-only");
  });
}

it("recovers an unregistered result without paying again", async () => {
  vi.mocked(ctx.addArtifact).mockRejectedValueOnce(Error("store unavailable"));
  await expect(run(2, "api")).rejects.toThrow("store unavailable");
  ctx.previousOutput = saved;
  await run(2, "api");
  expect(send).toHaveBeenCalledOnce();
});
it("requires confirmation after ambiguous failure and preserves previous steps", async () => {
  send.mockResolvedValueOnce(Response.json({ data: [{ b64_json: image.toString("base64") }] }))
    .mockRejectedValueOnce(Error("connection lost"));
  await expect(run(1, "api")).rejects.toThrow("connection lost");
  ctx.previousOutput = saved;
  expect(saved.checkpoint.completedPromptIndexes).toEqual([0]);
  vi.mocked(ctx.waitForManualAction).mockRejectedValueOnce(Error("stop"));
  await expect(run(1, "api")).rejects.toThrow("stop");
  expect(send).toHaveBeenCalledTimes(2);
  await run(1, "api");
  expect(send).toHaveBeenCalledTimes(3);
});
it("stops before sending on cancellation", async () => {
  abort.abort();
  await expect(run(2, "api")).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});
it("rejects invalid imports and closes the tab", async () => {
  fs.writeFileSync(source, "invalid");
  await expect(run(3)).rejects.toThrow("Expected a PNG");
  expect(tab.close).toHaveBeenCalledOnce();
  expect(ctx.addArtifact).not.toHaveBeenCalled();
});

it("restores a pending manual import without reopening the browser", async () => {
  vi.mocked(ctx.addArtifact).mockRejectedValueOnce(Error("interrupted"));
  await expect(run(3)).rejects.toThrow("interrupted");
  ctx.previousOutput = saved;
  await run(3);
  expect(tab.chooseImage).toHaveBeenCalledOnce();
  expect(openManualTab).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
});

it("rejects a mismatched checkpoint before submitting any more edits", async () => {
  await run(1, "api");
  saved.checkpoint.outputMappings[0].prompt = "unrelated";
  ctx.previousOutput = saved;
  await expect(run(1, "api")).rejects.toThrow("Checkpoint");
  expect(send).toHaveBeenCalledTimes(2);
});
