// Offline cross-repository check. Run after building both worktrees.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const { setTimeout: delay } = require("node:timers/promises");

async function main() {
  assert.equal(process.argv.length, 4, "Expected Navoke directory and fixture path");
  const [core, image] = process.argv.slice(2).map(file => fs.realpathSync(file));
  const { _electron } = createRequire(path.join(core, "package.json"))("playwright");
  const scratch = path.resolve(__dirname, "../.tmp");
  fs.mkdirSync(scratch, { recursive: true });
  const root = fs.mkdtempSync(path.join(scratch, "manual-"));
  const project = path.join(root, "project");
  const plugin = path.join(root, "plugin");
  fs.mkdirSync(project);
  fs.mkdirSync(plugin);
  for (const name of ["dist", "plugin.json", "skills"]) {
    fs.cpSync(path.join(__dirname, "..", name), path.join(plugin, name), { recursive: true });
  }
  const input = path.join(root, "input.json");
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
    path.join(core, "dist/cli/index.js"), "--project", project, ...args
  ], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }));
  const app = await _electron.launch({
    ...(process.env.NAVOKE_TEST_EXECUTABLE ? { executablePath: process.env.NAVOKE_TEST_EXECUTABLE } :
      { args: [path.join(core, "dist/main/main.js")] }),
    env: { ...process.env, OPENAI_API_KEY: "test-fixture", NAVOKE_USER_DATA_DIR: path.join(root, "profile") }
  });
  try {
    const page = await app.firstWindow();
    await page.evaluate(async dir => {
      await window.navoke.dismissFirstRunAgentSetup();
      await window.navoke.openProject(dir);
    }, project);
    await page.reload();
    await page.getByRole("button", { name: "Runs", exact: true }).waitFor();
    await app.evaluate(async ({ session, dialog }, file) => {
      const guest = session.fromPartition("persist:navoke-browser");
      guest.protocol.handle("https", () => new Response("<title>Manual fixture</title>", { headers: { "Content-Type": "text/html" } }));
      if (!await guest.protocol.isProtocolHandled("https")) throw Error("Offline fixture unavailable");
      await guest.cookies.set({ url: "https://chatgpt.com/", name: "fixture", value: "ready", secure: true });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, image);
    cli("plugin-install", plugin);
    const manifest = require("../plugin.json");
    const available = cli("workflows").workflows;
    for (const id of manifest.workflows) {
      const guide = fs.readFileSync(path.join(plugin, manifest.agentInstructions[id]), "utf8");
      const summary = guide.split(/\r?\n/).find(line => line.trim() && !line.startsWith("#"));
      const listed = available.find(entry => entry.manifest.id === id);
      assert.deepEqual(listed.agentInstructions, { summary });
      const detail = cli("workflow", id).workflow;
      assert.equal(detail.plugin.version, manifest.version);
      assert.deepEqual(detail.agentInstructions, { summary, markdown: guide });
    }
    const workflows = require("../plugin.json").workflows;
    const inputs = [
      { referenceImages: [image], subjectImages: [image, image], masterPrompt: "Set style", subjectInstruction: "Transform" },
      { sourceImages: [image], prompts: ["Side", "Back"], masterPrompt: "Rotate" },
      { prompt: "Draw" }, { image, prompt: "Edit" }
    ];
    const resume = page.getByRole("button", { name: "Resume workflow", exact: true });
    for (const [index, workflow] of workflows.entries()) {
      fs.writeFileSync(input, JSON.stringify(inputs[index]));
      const id = cli("run", workflow, "--input", input).run.id;
      const count = index < 2 ? 2 : 1;
      let steps = 0;
      for (let i = 0; i < 60; i++) {
        const { run, artifacts } = cli("get", id).detail;
        if (run.status === "completed") {
          assert.equal(steps, count + (index < 2 ? 1 : 0));
          const images = artifacts.filter(a => a.kind === "image" && run.output.artifactIds.includes(a.id));
          assert.equal(images.length, count);
          for (const result of images) assert.ok(fs.readFileSync(result.path).equals(fs.readFileSync(image)));
          assert.equal(run.output.artifactIds.length, count + 1);
          assert.equal(await app.evaluate(({ webContents }) => webContents.getAllWebContents().some(c => c.getURL().startsWith("https://chatgpt.com/"))), false);
          console.log(workflow, "passed", count, "image(s)");
          break;
        }
        if (run.status === "waiting_manual") {
          await resume.waitFor({ timeout: 5000 });
          await page.getByRole("button", { name: "Copy text", exact: true }).waitFor({ timeout: 5000 });
          const state = await app.evaluate(({ webContents, session }) => {
            const tabs = webContents.getAllWebContents().filter(c => c.getURL().startsWith("https://chatgpt.com/"));
            return [tabs.length, tabs[0].debugger.isAttached(), tabs[0].session === session.fromPartition("persist:navoke-browser")];
          });
          assert.deepEqual(state, [1, false, true]);
          steps++;
          await resume.click();
        } else assert.ok(["running", "queued"].includes(run.status), run.error || run.status);
        if (i === 59) throw Error("Timed out " + workflow);
        await delay(150);
      }
    }
    // Replace only the official endpoint in the test process. No real key or paid request.
    await app.evaluate((_electron, png) => {
      const original = globalThis.fetch;
      globalThis.imageCalls = [];
      globalThis.fetch = async (url, init) => {
        if (!String(url).startsWith("https://api.openai.com/")) return original(url, init);
        globalThis.imageCalls.push(String(url));
        return Response.json({ data: [{ b64_json: png }] });
      };
    }, fs.readFileSync(image).toString("base64"));
    for (const [index, workflow] of workflows.entries()) {
      fs.writeFileSync(input, JSON.stringify({ ...inputs[index], mode: "api" }));
      const id = cli("run", workflow, "--input", input).run.id;
      for (let attempt = 0; ; attempt++) {
        const { run, artifacts } = cli("get", id).detail;
        if (run.status === "completed") {
          const count = index < 2 ? 2 : 1;
          assert.equal(run.output.artifactIds.length, count + 1);
          assert.equal(artifacts.filter(a => a.kind === "image" && run.output.artifactIds.includes(a.id)).length, count);
          const calls = await app.evaluate(() => globalThis.imageCalls.splice(0));
          assert.deepEqual(calls, Array(count).fill("https://api.openai.com/v1/images/" + (index === 2 ? "generations" : "edits")));
          console.log(workflow, "mock API passed");
          break;
        }
        assert.ok(["queued", "running"].includes(run.status), run.error || run.status);
        if (attempt >= 50) throw Error("Mock API test timed out");
        await delay(150);
      }
    }
  } finally {
    await app.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
