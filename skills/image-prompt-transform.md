# Edit one source image

Use this workflow to change one image while preserving its identity, or to generate independent reference views for a 3D model.

## Specify what changes and what stays fixed

Pass one absolute path as the string `image` and one nonempty `prompt`. Define the edit, protected details and framing. For example, “Replace only the blue eye with amber glass. Preserve every other material, the silhouette, viewpoint, lighting and crop.”

## Prepare Hunyuan views from artwork

Reuse suitable originals. Start with front and back. Add a side only if it reveals useful shape or detail, and a top view when useful or requested. For each missing view, run a separate edit from the **same original** image, changing only the requested direction in the prompt. Never chain the generated views through Image Sequence. If you have a 3D model, prefer true orthographic renders using the Blender recipe in the Model Renderer render guide.

```json
{
  "mode": "manual",
  "image": "/project/references/bird-original.png",
  "prompt": "Using the attached clockwork bird as the original design reference, create one straight-on orthographic rear elevation. Preserve the design, pose, scale, brass plates, colors and asymmetric details. Show the entire subject centered on white with clear margins. No perspective, labels, shadows or extra views."
}
```

## Run and recover

Manual mode is the default. The user signs in, handles verification, attaches the displayed files, sends the prompts and saves each result. Resume to select the saved PNG, JPEG or WebP. Canceling the picker repeats the selection step. Never automate the website or collect its responses.

Use `"mode": "api"` only for authorized, separately billed requests. Each output costs a separate request. Navoke reads `OPENAI_API_KEY` from its process environment. Keep credentials out of inputs. Use regular image files up to 50 MB.

On interruption, check saved artifacts and the checkpoint first. Resume the original run when supported. A fresh run can repeat completed work. Check the original manual conversation for existing results. If API billing is uncertain, obtain explicit confirmation before resuming a pending request.

## Verify and hand off

Match the single image to `outputMapping` in `chatgpt-extension-image-prompt-manifest.json`. Compare protected features to the source. For a turnaround, compare landmarks, orientation, proportions and baseline across views. Disclose inferred hidden details. Rework inconsistent views from the original. Save each verified view separately as a PNG, converting the image data if necessary. Inspect the installed Hunyuan guide before uploading.
