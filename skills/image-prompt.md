# Generate one image from text

Use this workflow for a new image described entirely in words. For an edit that must preserve an existing image, choose Image Prompt Transform.

## Write the prompt

Name the subject and action first. Specify the viewpoint, crop, material, lighting and background that matter to the user. State any exact text in quotes. Describe the desired composition in the prompt. This workflow accepts no image attachments or separate camera settings.

```json
{
  "mode": "manual",
  "prompt": "Create a square product illustration of a small brass clockwork bird on a plain cream background. Show the entire bird in three-quarter view, with layered wing plates and a blue glass eye. Use soft daylight, generous margins and no lettering."
}
```

## Run and recover

Manual mode is the default. The user signs in, handles verification, attaches the displayed files, sends the prompts and saves each result. Resume to select the saved PNG, JPEG or WebP. Canceling the picker repeats the selection step. Never automate the website or collect its responses.

Use `"mode": "api"` only for authorized, separately billed requests. Each output costs a separate request. Navoke reads `OPENAI_API_KEY` from its process environment. Keep credentials out of inputs. Use regular image files up to 50 MB.

On interruption, check saved artifacts and the checkpoint first. Resume the original run when supported. A fresh run can repeat completed work. Check the original manual conversation for existing results. If API billing is uncertain, obtain explicit confirmation before resuming a pending request.

## Check the result

Expect one image and `chatgpt-extension-prompt-image-manifest.json`. Match `outputMapping.artifactId` to the saved image. Check the requested subject, crop and text. If only one detail needs correction, use the approved image as the source for a targeted edit.
