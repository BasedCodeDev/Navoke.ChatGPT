"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createWorkflows = createWorkflows;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
function imageType(data) {
    if (data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
        return "image/png";
    if (data.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")))
        return "image/jpeg";
    if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP")
        return "image/webp";
    throw new Error("Expected a PNG, JPEG or WebP image.");
}
function readImage(file) {
    const stat = node_fs_1.default.lstatSync(file);
    if (!stat.isFile() || stat.size > 50_000_000)
        throw new Error("Choose an image under 50 MB.");
    const data = node_fs_1.default.readFileSync(file);
    imageType(data);
    return data;
}
async function generate(prompt, images, ctx, minutes, beforeSend) {
    const key = process.env.OPENAI_API_KEY;
    if (!key || /[^!-~]/.test(key))
        throw new Error("API mode requires OPENAI_API_KEY in Navoke's environment. Alternatively select manual mode.");
    const headers = new Headers({ Authorization: "Bearer " + key });
    const model = "gpt-image-2.6-sunburst";
    let body;
    if (images.length) {
        if (images.length > 16)
            throw new Error("An API edit supports at most 16 images including the subject.");
        body = new FormData();
        body.set("model", model);
        body.set("prompt", prompt);
        for (const file of images) {
            const data = readImage(file);
            body.append("image[]", new Blob([data], { type: imageType(data) }), node_path_1.default.basename(file));
        }
    }
    else {
        headers.set("Content-Type", "application/json");
        body = JSON.stringify({ model, prompt });
    }
    await beforeSend();
    ctx.signal.throwIfAborted();
    const response = await fetch("https://api.openai.com/v1/images/" + (images.length ? "edits" : "generations"), {
        method: "POST", redirect: "error", headers, body,
        signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(Math.ceil(minutes * 60000))])
    });
    if (!response.ok)
        throw new Error("Images API returned HTTP " + response.status + ". No automatic retry.");
    const value = await response.json();
    const encoded = value.data?.[0]?.b64_json;
    if (!encoded)
        throw new Error("Images API returned no image. Check billing before retrying.");
    return Buffer.from(encoded, "base64");
}
async function execute(sdk, input, ctx, plan) {
    const items = plan.completed;
    const used = new Set();
    if (items.length > plan.count)
        throw new Error("Invalid checkpoint length");
    for (const [i, item] of items.entries()) {
        const fields = plan.item(i, items[i - 1]).fields;
        if (Object.entries(fields).some(([k, v]) => item[k] !== v) ||
            node_path_1.default.dirname(node_path_1.default.resolve(item.outputPath)) !== node_path_1.default.resolve(ctx.artifactDir))
            throw new Error("Checkpoint does not match this run.");
        readImage(item.outputPath);
        used.add(node_path_1.default.basename(item.outputPath));
    }
    const snapshot = (pending) => ({
        artifactIds: items.map(item => item.artifactId),
        summary: items.length + " of " + plan.count + " images saved",
        checkpoint: plan.checkpoint([...items], pending)
    });
    let tab;
    try {
        while (items.length < plan.count) {
            const index = items.length;
            const job = plan.item(index, items.at(-1));
            const pendingFile = node_path_1.default.join(ctx.artifactDir, ".pending-" + job.fields.pairId);
            await ctx.pauseIfRequested("Paused before image " + (index + 1));
            ctx.signal.throwIfAborted();
            await ctx.step("Image " + (index + 1) + " of " + plan.count, 100 * index / plan.count);
            let bytes;
            if (plan.pending && node_fs_1.default.existsSync(pendingFile)) {
                bytes = readImage(pendingFile);
            }
            else {
                if (input.mode === "manual") {
                    if (!tab) {
                        if (!sdk.browser.openManualTab)
                            throw new Error("Update Navoke to use manual integrated browser tabs.");
                        tab = await sdk.browser.openManualTab({
                            url: "https://chatgpt.com/", runId: ctx.runId, workflowId: plan.id, signal: ctx.signal
                        });
                        if (plan.setup) {
                            tab.show({ text: plan.setup.prompt, files: plan.setup.images });
                            await ctx.waitForManualAction("Sign in and complete verification if requested. For recovery open the original conversation. Otherwise send this setup once, then resume.");
                        }
                    }
                    await ctx.updateOutput(snapshot(true));
                    let file;
                    do {
                        tab.show({ text: job.prompt, files: job.images });
                        await ctx.waitForManualAction("Image " + (index + 1) + ". Sign in if needed. Check for an existing result before submitting. Save the result, then resume to choose the saved image.");
                        file = await tab.chooseImage();
                    } while (!file);
                    bytes = readImage(file);
                }
                else {
                    if (plan.pending) {
                        await ctx.waitForManualAction("The previous API request may have been billed. Resume only to authorize another paid request for image " + (index + 1) + ". Otherwise cancel.");
                    }
                    bytes = await generate([plan.setup?.prompt, job.prompt].filter(Boolean).join("\n\n"), [...(plan.setup?.images ?? []), ...job.images], ctx, input.timeoutMinutes, () => ctx.updateOutput(snapshot(true)));
                }
                imageType(bytes);
                // Keep a recoverable result through registration and checkpoint persistence.
                const staging = pendingFile + "." + crypto.randomUUID();
                node_fs_1.default.writeFileSync(staging, bytes, { flag: "wx" });
                node_fs_1.default.renameSync(staging, pendingFile);
            }
            ctx.signal.throwIfAborted();
            const mimeType = imageType(bytes);
            const name = job.filename(extensionForMimeType(mimeType), used);
            const outputPath = node_path_1.default.join(ctx.artifactDir, name);
            if (!node_fs_1.default.existsSync(outputPath))
                node_fs_1.default.copyFileSync(pendingFile, outputPath, node_fs_1.default.constants.COPYFILE_EXCL);
            else if (!plan.pending || !readImage(outputPath).equals(bytes))
                throw new Error("Output file already exists.");
            const artifact = await ctx.addArtifact({ name, kind: "image", path: outputPath, mimeType, metadata: {
                    source: input.mode === "api" ? "openai-images" : "chatgpt-manual", ...job.fields, ...job.metadata
                } });
            items.push({ ...job.fields, outputPath, artifactId: artifact.id });
            await ctx.updateOutput(snapshot(false));
            node_fs_1.default.unlinkSync(pendingFile);
            plan.pending = false;
        }
        ctx.signal.throwIfAborted();
        const file = node_path_1.default.join(ctx.artifactDir, plan.manifest);
        sdk.files.writeJson(file, { ...input, ...plan.metadata(items) });
        const manifest = await ctx.addArtifact({ name: plan.manifest, path: file, kind: "json", mimeType: "application/json" });
        const output = snapshot(false);
        output.artifactIds.push(manifest.id);
        return { ...output, presentation: plan.presentation(items, manifest.id) };
    }
    finally {
        await tab?.close();
    }
}
function createWorkflows(sdk) {
    const { z } = sdk.schema;
    const modeField = {
        name: "mode", label: "Generation method", type: "select", defaultValue: "manual",
        options: [{ label: "ChatGPT · manual in Navoke", value: "manual" }, { label: "Images API · separately billed", value: "api" }],
        help: "Manual mode guides you through sending prompts and importing saved images. API mode sends prompts and files to OpenAI using OPENAI_API_KEY."
    };
    const mode = z.enum(["manual", "api"]).default("manual");
    const outputMappingSchema = z.object({
        subjectIndex: z.number(),
        subjectImage: z.string(),
        pairId: z.string(),
        artifactId: z.string(),
        outputPath: z.string()
    });
    const pausedSubjectSchema = z.object({
        subjectIndex: z.number(),
        reason: z.string().optional(),
        baseline: z.unknown().optional(),
        captureDiagnostics: z.unknown().optional()
    });
    const checkpointSchema = z.object({
        setupCompleted: z.boolean(),
        completedSubjectIndexes: z.array(z.number()),
        outputMappings: z.array(outputMappingSchema),
        pausedSubject: pausedSubjectSchema.nullable().optional()
    });
    const inputSchema = z.object({
        referenceImages: z.array(z.string()).optional().default([]),
        subjectImages: z.array(z.string()).min(1, "Choose at least one subject image."),
        masterPrompt: z.string().min(1, "Master prompt is required."),
        subjectInstruction: z.string().optional().default(""),
        timeoutMinutes: z.number().min(1).max(240).optional().default(60),
        mode
    });
    const outputSchema = z.object({
        artifactIds: z.array(z.string()),
        summary: z.string(),
        presentation: z.unknown().optional(),
        checkpoint: checkpointSchema.optional()
    });
    const sequenceOutputMappingSchema = z.object({
        promptIndex: z.number(),
        prompt: z.string(),
        inputImage: z.string(),
        pairId: z.string(),
        artifactId: z.string(),
        outputPath: z.string()
    });
    const pausedPromptSchema = z.object({
        promptIndex: z.number(),
        inputImage: z.string().optional(),
        reason: z.string().optional(),
        baseline: z.unknown().optional(),
        captureDiagnostics: z.unknown().optional()
    });
    const sequenceCheckpointSchema = z.object({
        setupCompleted: z.boolean(),
        completedPromptIndexes: z.array(z.number()),
        outputMappings: z.array(sequenceOutputMappingSchema),
        pausedPrompt: pausedPromptSchema.nullable().optional()
    });
    const promptSequenceSchema = z.preprocess((value) => Array.isArray(value)
        ? value
            .map((item) => (typeof item === "string" ? item.trim() : item))
            .filter((item) => typeof item !== "string" || item.length > 0)
        : value, z.array(z.string().min(1)).min(1, "Add at least one prompt."));
    const sequenceInputSchema = z.object({
        sourceImages: z.array(z.string()).length(1, "Choose exactly one source image."),
        prompts: promptSequenceSchema,
        masterPrompt: z.string().optional().default("").transform((value) => value.trim()),
        masterPromptSuffix: z.string().optional().default("").transform((value) => value.trim()),
        timeoutMinutes: z.number().min(1).max(240).optional().default(60),
        mode
    });
    const sequenceOutputSchema = z.object({
        artifactIds: z.array(z.string()),
        summary: z.string(),
        presentation: z.unknown().optional(),
        checkpoint: sequenceCheckpointSchema.optional()
    });
    const promptImageOutputMappingSchema = z.object({
        prompt: z.string(),
        pairId: z.string(),
        artifactId: z.string(),
        outputPath: z.string()
    });
    const imagePromptOutputMappingSchema = z.object({
        image: z.string(),
        prompt: z.string(),
        pairId: z.string(),
        artifactId: z.string(),
        outputPath: z.string()
    });
    const pausedPromptImageSchema = z.object({
        reason: z.string().optional(),
        baseline: z.unknown().optional(),
        captureDiagnostics: z.unknown().optional()
    });
    const promptImageCheckpointSchema = z.object({
        completed: z.boolean(),
        outputMapping: promptImageOutputMappingSchema.nullable().optional(),
        pausedPrompt: pausedPromptImageSchema.nullable().optional()
    });
    const imagePromptCheckpointSchema = z.object({
        completed: z.boolean(),
        outputMapping: imagePromptOutputMappingSchema.nullable().optional(),
        pausedPrompt: pausedPromptImageSchema.nullable().optional()
    });
    const promptImageInputSchema = z.object({
        prompt: z.string().trim().min(1, "Prompt is required."),
        timeoutMinutes: z.number().min(1).max(240).optional().default(60),
        mode
    });
    const imagePromptInputSchema = z.object({
        image: z.string().trim().min(1, "Source image is required."),
        prompt: z.string().trim().min(1, "Prompt is required."),
        timeoutMinutes: z.number().min(1).max(240).optional().default(60),
        mode
    });
    const promptImageOutputSchema = z.object({
        artifactIds: z.array(z.string()),
        summary: z.string(),
        presentation: z.unknown().optional(),
        checkpoint: promptImageCheckpointSchema.optional()
    });
    const imagePromptOutputSchema = z.object({
        artifactIds: z.array(z.string()),
        summary: z.string(),
        presentation: z.unknown().optional(),
        checkpoint: imagePromptCheckpointSchema.optional()
    });
    const chatGptImageTransformWorkflow = {
        manifest: {
            id: "navoke.chatgpt.extension-image-transform",
            title: "ChatGPT Image Transform",
            description: "Apply instructions and reference images to each subject.",
            category: "chatgpt",
            version: "0.3.1",
            concurrency: 1,
            requiresBrowser: false,
            targetUrl: "https://chatgpt.com/",
            outputKinds: ["image", "json"],
            inputFields: [
                { name: "referenceImages", label: "Reference images", type: "fileList" },
                { name: "subjectImages", label: "Subject images", type: "fileList", required: true },
                { name: "masterPrompt", label: "Master prompt", type: "textarea", required: true },
                { name: "subjectInstruction", label: "Per-subject instruction", type: "textarea" },
                modeField
            ]
        },
        inputSchema,
        outputSchema,
        canResumeFailedRun(run) {
            const parsed = outputSchema.safeParse(run.output);
            return run.status === "failed" && parsed.success && !!parsed.data.checkpoint;
        },
        async run(input, ctx) {
            const saved = ctx.previousOutput ? checkpointSchema.parse(outputSchema.parse(ctx.previousOutput).checkpoint) : undefined;
            return outputSchema.parse(await execute(sdk, input, ctx, {
                id: this.manifest.id, manifest: "chatgpt-extension-manifest.json",
                completed: saved?.outputMappings ?? [], pending: !!saved?.pausedSubject,
                count: input.subjectImages.length,
                setup: { prompt: input.masterPrompt, images: input.referenceImages },
                item(subjectIndex) {
                    const subjectImage = input.subjectImages[subjectIndex];
                    return {
                        fields: { subjectIndex, subjectImage, pairId: "subject-" + (subjectIndex + 1) },
                        metadata: {
                            inputImage: subjectImage, masterPrompt: input.masterPrompt,
                            subjectInstruction: input.subjectInstruction, referenceImages: input.referenceImages
                        },
                        images: [subjectImage], prompt: input.subjectInstruction,
                        filename: (ext, used) => outputFileNameForSubject(subjectImage, subjectIndex, ext, used)
                    };
                },
                checkpoint: (outputMappings, pending) => ({
                    setupCompleted: true, completedSubjectIndexes: outputMappings.map(m => m.subjectIndex), outputMappings,
                    pausedSubject: pending ? { subjectIndex: outputMappings.length } : null
                }),
                presentation: (items, id) => buildSubjectPresentation(input, items, id),
                metadata: outputMappings => ({ outputMappings })
            }));
        }
    };
    const chatGptImageSequenceWorkflow = {
        manifest: {
            id: "navoke.chatgpt.extension-image-sequence",
            title: "ChatGPT Image Prompt Sequence",
            description: "Chain prompts using each previous image as input.",
            category: "chatgpt",
            version: "0.3.1",
            concurrency: 1,
            requiresBrowser: false,
            targetUrl: "https://chatgpt.com/",
            outputKinds: ["image", "json"],
            inputFields: [
                { name: "sourceImages", label: "Source image", type: "fileList", required: true },
                {
                    name: "masterPrompt",
                    label: "Setup prompt",
                    type: "textarea",
                    help: "Optional global setup sent with the source image before the prompt sequence."
                },
                {
                    name: "masterPromptSuffix",
                    label: "Setup prompt suffix",
                    type: "textarea",
                    help: "Optional text appended to the setup prompt before submission."
                },
                {
                    name: "prompts",
                    label: "Prompt sequence",
                    type: "stringList",
                    required: true,
                    help: "Ordered prompts. Each prompt receives the previous generated result as its input."
                },
                modeField
            ]
        },
        inputSchema: sequenceInputSchema,
        outputSchema: sequenceOutputSchema,
        canResumeFailedRun(run) {
            const parsed = sequenceOutputSchema.safeParse(run.output);
            return run.status === "failed" && parsed.success && !!parsed.data.checkpoint;
        },
        async run(input, ctx) {
            const saved = ctx.previousOutput ? sequenceCheckpointSchema.parse(sequenceOutputSchema.parse(ctx.previousOutput).checkpoint) : undefined;
            const effectiveMasterPrompt = sequenceSetupPrompt(input);
            return sequenceOutputSchema.parse(await execute(sdk, input, ctx, {
                id: this.manifest.id, manifest: "chatgpt-extension-sequence-manifest.json",
                completed: saved?.outputMappings ?? [], pending: !!saved?.pausedPrompt,
                count: input.prompts.length,
                setup: effectiveMasterPrompt ? { prompt: effectiveMasterPrompt, images: input.mode === "api" ? [] : input.sourceImages } : undefined,
                item(promptIndex, previous) {
                    const inputImage = previous?.outputPath ?? input.sourceImages[0];
                    const prompt = input.prompts[promptIndex];
                    return {
                        fields: { promptIndex, inputImage, prompt, pairId: "prompt-" + (promptIndex + 1) },
                        metadata: {
                            workflowKind: "image-sequence", sourceImage: input.sourceImages[0],
                            masterPrompt: input.masterPrompt, masterPromptSuffix: input.masterPromptSuffix, effectiveMasterPrompt
                        },
                        images: [inputImage], prompt,
                        filename: (ext, used) => outputFileNameForPrompt(input.sourceImages[0], promptIndex, ext, used)
                    };
                },
                checkpoint: (outputMappings, pending) => ({
                    setupCompleted: true, completedPromptIndexes: outputMappings.map(m => m.promptIndex), outputMappings,
                    pausedPrompt: pending ? { promptIndex: outputMappings.length, inputImage: outputMappings.at(-1)?.outputPath ?? input.sourceImages[0] } : null
                }),
                presentation: (items, id) => buildSequencePresentation(input, items, id),
                metadata: outputMappings => ({ outputMappings, effectiveMasterPrompt })
            }));
        }
    };
    const chatGptPromptImageWorkflow = {
        manifest: {
            id: "navoke.chatgpt.extension-image-prompt",
            title: "ChatGPT Prompt To Image",
            description: "Create one image from text.",
            category: "chatgpt",
            version: "0.3.1",
            concurrency: 1,
            requiresBrowser: false,
            targetUrl: "https://chatgpt.com/",
            outputKinds: ["image", "json"],
            inputFields: [
                { name: "prompt", label: "Prompt", type: "textarea", required: true },
                modeField
            ]
        },
        inputSchema: promptImageInputSchema,
        outputSchema: promptImageOutputSchema,
        canResumeFailedRun(run) {
            const parsed = promptImageOutputSchema.safeParse(run.output);
            return run.status === "failed" && parsed.success && !!parsed.data.checkpoint;
        },
        async run(input, ctx) {
            const saved = ctx.previousOutput ? promptImageCheckpointSchema.parse(promptImageOutputSchema.parse(ctx.previousOutput).checkpoint) : undefined;
            const { prompt } = input;
            return promptImageOutputSchema.parse(await execute(sdk, input, ctx, {
                id: this.manifest.id, manifest: "chatgpt-extension-prompt-image-manifest.json",
                completed: saved?.outputMapping ? [saved.outputMapping] : [], pending: !!saved?.pausedPrompt,
                count: 1,
                item: () => ({
                    fields: { prompt, pairId: "prompt" },
                    metadata: { workflowKind: "image-prompt" },
                    images: [], prompt,
                    filename: (ext, used) => outputFileNameForPromptImage(prompt, ext, used)
                }),
                checkpoint: (items, pending) => ({
                    completed: !!items.length, outputMapping: items[0] ?? null, pausedPrompt: pending ? {} : null
                }),
                presentation: (items, id) => buildPromptImagePresentation(input, items[0], id),
                metadata: items => ({ outputMapping: items[0] })
            }));
        }
    };
    const chatGptImagePromptWorkflow = {
        manifest: {
            id: "navoke.chatgpt.extension-image-prompt-transform",
            title: "ChatGPT Image And Prompt To Image",
            description: "Edit one image using a prompt.",
            category: "chatgpt",
            version: "0.3.1",
            concurrency: 1,
            requiresBrowser: false,
            targetUrl: "https://chatgpt.com/",
            outputKinds: ["image", "json"],
            inputFields: [
                {
                    name: "image",
                    label: "Source image",
                    type: "fileList",
                    required: true,
                    fileValue: "single",
                    maxFiles: 1,
                    filePickerTitle: "Choose source image",
                    fileFilters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }]
                },
                { name: "prompt", label: "Prompt", type: "textarea", required: true },
                modeField
            ]
        },
        inputSchema: imagePromptInputSchema,
        outputSchema: imagePromptOutputSchema,
        canResumeFailedRun(run) {
            const parsed = imagePromptOutputSchema.safeParse(run.output);
            return run.status === "failed" && parsed.success && !!parsed.data.checkpoint;
        },
        async run(input, ctx) {
            const saved = ctx.previousOutput ? imagePromptCheckpointSchema.parse(imagePromptOutputSchema.parse(ctx.previousOutput).checkpoint) : undefined;
            const { image, prompt } = input;
            return imagePromptOutputSchema.parse(await execute(sdk, input, ctx, {
                id: this.manifest.id, manifest: "chatgpt-extension-image-prompt-manifest.json",
                completed: saved?.outputMapping ? [saved.outputMapping] : [], pending: !!saved?.pausedPrompt,
                count: 1,
                item: () => ({
                    fields: { image, prompt, pairId: "image-prompt" },
                    metadata: { workflowKind: "image-prompt-transform", inputImage: image },
                    images: [image], prompt,
                    filename: (ext, used) => outputFileNameForImagePrompt(image, prompt, ext, used)
                }),
                checkpoint: (items, pending) => ({
                    completed: !!items.length, outputMapping: items[0] ?? null, pausedPrompt: pending ? {} : null
                }),
                presentation: (items, id) => buildImagePromptPresentation(input, items[0], id),
                metadata: items => ({ outputMapping: items[0] })
            }));
        }
    };
    return [chatGptImageTransformWorkflow, chatGptImageSequenceWorkflow, chatGptPromptImageWorkflow, chatGptImagePromptWorkflow];
    function buildSubjectPresentation(input, outputMappings, manifestArtifactId) {
        return {
            title: "Input and output pairs",
            groups: [
                {
                    id: "context",
                    title: "Setup context",
                    items: [
                        { kind: "text", label: "Master prompt", value: input.masterPrompt },
                        {
                            kind: "grid",
                            label: "Reference images",
                            items: input.referenceImages.map((filePath, index) => ({
                                kind: "inputFile",
                                label: `Reference ${index + 1}`,
                                field: "referenceImages",
                                index,
                                path: filePath
                            }))
                        }
                    ]
                },
                {
                    id: "results",
                    title: "Subject results",
                    items: input.subjectImages.map((filePath, index) => {
                        const mapping = outputMappings.find((candidate) => candidate.subjectIndex === index);
                        return {
                            kind: "pair",
                            label: `Subject ${index + 1}`,
                            left: {
                                kind: "grid",
                                items: [
                                    { kind: "inputFile", label: "Input", field: "subjectImages", index, path: filePath },
                                    {
                                        kind: "text",
                                        label: "Instruction",
                                        value: input.subjectInstruction.trim() || "No per-subject text."
                                    }
                                ]
                            },
                            right: mapping
                                ? { kind: "artifact", label: "Output", artifactId: mapping.artifactId, preview: "image" }
                                : { kind: "text", label: "Output", value: "No output artifact is available yet." }
                        };
                    })
                },
                { id: "support", title: "Supporting artifacts", items: [{ kind: "artifact", label: "Manifest", artifactId: manifestArtifactId }] }
            ]
        };
    }
    function buildSequencePresentation(input, outputMappings, manifestArtifactId) {
        return {
            title: "Prompt sequence results",
            groups: [
                {
                    id: "context",
                    title: "Sequence context",
                    items: [
                        { kind: "inputFile", label: "Source image", field: "sourceImages", index: 0, path: input.sourceImages[0] ?? "" },
                        { kind: "text", label: "Setup prompt", value: sequenceSetupPrompt(input) || "No setup prompt was sent." }
                    ]
                },
                {
                    id: "results",
                    title: "Generated sequence",
                    items: input.prompts.map((prompt, index) => {
                        const mapping = outputMappings.find((candidate) => candidate.promptIndex === index);
                        return {
                            kind: "pair",
                            label: `Prompt ${index + 1}`,
                            left: { kind: "text", label: "Prompt", value: prompt },
                            right: mapping
                                ? { kind: "artifact", label: "Output", artifactId: mapping.artifactId, preview: "image" }
                                : { kind: "text", label: "Output", value: "No output artifact is available yet." }
                        };
                    })
                },
                { id: "support", title: "Supporting artifacts", items: [{ kind: "artifact", label: "Manifest", artifactId: manifestArtifactId }] }
            ]
        };
    }
    function buildPromptImagePresentation(input, outputMapping, manifestArtifactId) {
        return {
            title: "Prompt result",
            groups: [
                {
                    id: "result",
                    title: "Generated image",
                    items: [
                        {
                            kind: "pair",
                            label: "Prompt",
                            left: { kind: "text", label: "Prompt", value: input.prompt },
                            right: outputMapping
                                ? { kind: "artifact", label: "Output", artifactId: outputMapping.artifactId, preview: "image" }
                                : { kind: "text", label: "Output", value: "No output artifact is available yet." }
                        }
                    ]
                },
                { id: "support", title: "Supporting artifacts", items: [{ kind: "artifact", label: "Manifest", artifactId: manifestArtifactId }] }
            ]
        };
    }
    function buildImagePromptPresentation(input, outputMapping, manifestArtifactId) {
        return {
            title: "Image prompt result",
            groups: [
                {
                    id: "result",
                    title: "Generated image",
                    items: [
                        {
                            kind: "pair",
                            label: "Image prompt",
                            left: {
                                kind: "grid",
                                items: [
                                    { kind: "inputFile", label: "Source image", field: "image", index: 0, path: input.image },
                                    { kind: "text", label: "Prompt", value: input.prompt }
                                ]
                            },
                            right: outputMapping
                                ? { kind: "artifact", label: "Output", artifactId: outputMapping.artifactId, preview: "image" }
                                : { kind: "text", label: "Output", value: "No output artifact is available yet." }
                        }
                    ]
                },
                { id: "support", title: "Supporting artifacts", items: [{ kind: "artifact", label: "Manifest", artifactId: manifestArtifactId }] }
            ]
        };
    }
}
function extensionForMimeType(mimeType) {
    if (mimeType === "image/webp")
        return "webp";
    if (mimeType === "image/jpeg")
        return "jpg";
    return "png";
}
function safeStem(filePath) {
    return node_path_1.default.parse(node_path_1.default.basename(filePath)).name.replace(/[^\w.-]+/g, "_") || "subject";
}
function safePromptStem(prompt) {
    return prompt.trim().slice(0, 64).replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "") || "prompt";
}
function outputFileNameForSubject(subjectImage, subjectIndex, extension, usedNames) {
    const baseName = `${safeStem(subjectImage)}-chatgpt`;
    let candidate = `${baseName}.${extension}`;
    if (!usedNames.has(candidate)) {
        usedNames.add(candidate);
        return candidate;
    }
    candidate = `${baseName}-${subjectIndex + 1}.${extension}`;
    let duplicate = 2;
    while (usedNames.has(candidate)) {
        candidate = `${baseName}-${subjectIndex + 1}-${duplicate}.${extension}`;
        duplicate += 1;
    }
    usedNames.add(candidate);
    return candidate;
}
function outputFileNameForPrompt(sourceImage, promptIndex, extension, usedNames) {
    const baseName = `${safeStem(sourceImage)}-prompt-${String(promptIndex + 1).padStart(2, "0")}-chatgpt`;
    let candidate = `${baseName}.${extension}`;
    let duplicate = 2;
    while (usedNames.has(candidate)) {
        candidate = `${baseName}-${duplicate}.${extension}`;
        duplicate += 1;
    }
    usedNames.add(candidate);
    return candidate;
}
function outputFileNameForPromptImage(prompt, extension, usedNames) {
    const baseName = `${safePromptStem(prompt)}-chatgpt`;
    return uniqueOutputFileName(baseName, extension, usedNames);
}
function outputFileNameForImagePrompt(sourceImage, prompt, extension, usedNames) {
    const baseName = `${safeStem(sourceImage)}-${safePromptStem(prompt)}-chatgpt`;
    return uniqueOutputFileName(baseName, extension, usedNames);
}
function uniqueOutputFileName(baseName, extension, usedNames) {
    let candidate = `${baseName}.${extension}`;
    let duplicate = 2;
    while (usedNames.has(candidate)) {
        candidate = `${baseName}-${duplicate}.${extension}`;
        duplicate += 1;
    }
    usedNames.add(candidate);
    return candidate;
}
function sequenceSetupPrompt(input) {
    if (!input.masterPrompt || !input.masterPromptSuffix)
        return input.masterPrompt;
    return `${input.masterPrompt}\n\n${input.masterPromptSuffix}`;
}
