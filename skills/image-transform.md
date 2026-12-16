# Apply a common transformation to independent subjects

Use this workflow when multiple subjects share an art direction or a subject needs separate style references. Each subject produces its own image.

## Assign the images

Put shared examples in optional `referenceImages` and the actual inputs in `subjectImages`. Use absolute paths. The required `masterPrompt` defines what the references control and which features must survive. The same optional `subjectInstruction` applies to each subject. Split the run if the instructions differ between subjects.

```json
{
  "mode": "manual",
  "referenceImages": ["/project/style/watercolor.png"],
  "subjectImages": ["/project/subjects/bird.png", "/project/subjects/fox.png"],
  "masterPrompt": "Use the reference only for watercolor technique, paper texture and palette. Preserve each subject's silhouette, pose and identifying features. Keep the background white.",
  "subjectInstruction": "Paint the current subject alone, centered and fully visible. Do not include subjects from earlier images."
}
```

In manual mode, send the setup with the references once, then one subject per step in that conversation. API jobs are independent. Each receives the master text and subject instruction, with reference images first and the current subject last. Use at most 15 references plus one subject in API mode.

## Run and recover

Manual mode is the default. The user signs in, handles verification, attaches the displayed files, sends the prompts and saves each result. Resume to select the saved PNG, JPEG or WebP. Canceling the picker repeats the selection step. Never automate the website or collect its responses.

Use `"mode": "api"` only for authorized, separately billed requests. Each output costs a separate request. Navoke reads `OPENAI_API_KEY` from its process environment. Keep credentials out of inputs. Use regular image files up to 50 MB.

On interruption, check saved artifacts and the checkpoint first. Resume the original run when supported. A fresh run can repeat completed work. Check the original manual conversation for existing results. If API billing is uncertain, obtain explicit confirmation before resuming a pending request.

## Check the batch

Match each `subjectIndex` and `subjectImage` to its saved artifact in `chatgpt-extension-manifest.json` under `outputMappings`. Check that every subject appears once per input entry, the treatment is consistent and details have not leaked between subjects. Report missing or incorrect pairs by index.
