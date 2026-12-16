# Make progressive edits to one image

Use this workflow when each edit should build on the last result. For independent views, use a separate Image Prompt Transform run from the same original for each view.

## Plan the sequence

Supply exactly one absolute path in `sourceImages` and a nonempty ordered `prompts` array. Describe one change per step and repeat important constraints. The first step uses the source. Each later step uses the previous saved output, so an early error can propagate.

```json
{
  "mode": "manual",
  "sourceImages": ["/project/bird.png"],
  "masterPrompt": "Keep the bird's identity, pose and framing fixed throughout this restoration.",
  "masterPromptSuffix": "Only generate images, one at a time, no text responses after the first response to this message. Respond \"Ready\" when you're ready to proceed.",
  "prompts": [
    "Polish the brass wing plates while preserving their shape and the bird's pose.",
    "Keep the polished wings and add a fine silver rim around the eye. Preserve the pose and framing."
  ]
}
```

In manual mode, use the setup and suffix above when appropriate unless the user directs otherwise. The CLI does not supply the suffix automatically. It is appended only to a nonblank setup. Send the setup with the original once, then the displayed image and text for each step. The suffix is never a separate step.

In API mode omit conversational instructions such as “Ready”. The plugin includes setup text with each request and sends only the current step's input image. Each prompt must make sense without chat history.

## Run and recover

Manual mode is the default. The user signs in, handles verification, attaches the displayed files, sends the prompts and saves each result. Resume to select the saved PNG, JPEG or WebP. Canceling the picker repeats the selection step. Never automate the website or collect its responses.

Use `"mode": "api"` only for authorized, separately billed requests. Each output costs a separate request. Navoke reads `OPENAI_API_KEY` from its process environment. Keep credentials out of inputs. Use regular image files up to 50 MB.

On interruption, check saved artifacts and the checkpoint first. Resume the original run when supported. A fresh run can repeat completed work. Check the original manual conversation for existing results. If API billing is uncertain, obtain explicit confirmation before resuming a pending request.

## Verify continuity

Inspect `outputMappings` in `chatgpt-extension-sequence-manifest.json`. Match each `promptIndex` to the expected input and output. Compare each saved image with both the prior step and the original. Identify the first point of drift before suggesting a correction.
