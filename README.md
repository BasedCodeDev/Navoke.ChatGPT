# Navoke ChatGPT

Navoke workflow plugin `navoke.chatgpt` for plugin API 2. Requires Navoke 0.3.0 or later. Install the app update first. Image fields, historical workflow IDs and manifest filenames are retained for saved projects and external integrations. Finish old runs before upgrading because recovery requires the original plugin version.

## Choose a generation method

- **Manual in Navoke** is the default (`"mode":"manual"`). The visible workflow tab uses Navoke’s persistent browser session. Sign in and complete any verification there. Attach the listed files, copy the text, submit it yourself and save the resulting image. Choose Resume workflow to select the saved PNG, JPEG or WebP. Canceling the picker returns to the same step. The plugin never reads the conversation or submits through the website. This respects the [ChatGPT terms](https://openai.com/policies/terms-of-use/).
- **Images API** (`"mode":"api"`) sends the supplied text and images to OpenAI and incurs separate API charges. Configure OPENAI_API_KEY in the environment of the process starting Navoke. Keep keys out of workflow inputs and project files. Install only trusted plugins because they execute within that process. The plugin uses [GPT Image 2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) for generation and editing. API access is separate from browser sign-in. Each output is an independent request, so use image instructions that make sense without conversation history. Setup text is included with each job. Reference images precede the current subject. The sequence uses the last saved image as the next input.

Review saved outputs before resuming a failed run. A stored pending image is reused. An uncertain API request requires explicit confirmation before another charge is possible. Canceling locally cannot retract a submitted request. Starting a fresh run can repeat the entire sequence.

Run `node tests/integrated.cjs /path/to/built/Navoke /path/to/fixture.png` after building. This uses a temporary project with an intercepted website, simulated file choices and mocked API responses. Set NAVOKE_TEST_EXECUTABLE for a packaged build.

## Workflows

Use `navoke workflows` to choose a workflow and `navoke workflow <workflowId>` to read its installed guide before preparing inputs.

- [`navoke.chatgpt.extension-image-transform`](skills/image-transform.md)
- [`navoke.chatgpt.extension-image-sequence`](skills/image-sequence.md)
- [`navoke.chatgpt.extension-image-prompt`](skills/image-prompt.md)
- [`navoke.chatgpt.extension-image-prompt-transform`](skills/image-prompt-transform.md)

## Install

Open a project in Navoke and paste the public GitHub repository URL into **Plugins**.
Review the source and capabilities before approving. For a local install, use a clean
checkout of this repository and select its root folder in **Plugins**.
The compiled JavaScript is included. Navoke supplies the workflow SDK.

## Development

Use Node.js 22.12 or newer. Run `npm ci`, `npm run typecheck`, `npm run build`
and `npm test`. Keep the plugin ID and workflow IDs stable. For an update,
increase the semantic version in `plugin.json` and synchronize the package and
workflow versions. Rebuild and commit the runtime files in `dist/` to `main`.
Navoke installs from that branch without running npm.

Extracted from Based.Navoke at `4e4f5d9`. See [LICENSE](LICENSE).
