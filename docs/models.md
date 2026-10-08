# Model list

The models the app offers are listed in `Android/src/app/src/main/assets/model_allowlist.json`, which ships inside the APK. The app never fetches a model list from the network, so it doesn't depend on Google's GitHub.

## Current models

| Model | Size | For phones with | Download URL |
|---|---|---|---|
| Gemma-4-E2B-it | 2.6 GB | 8 GB RAM or more | `huggingface.co/litert-community/gemma-4-E2B-it-litert-lm`, pinned commit |
| Qwen2.5-1.5B-Instruct | 1.6 GB | 6 GB RAM or more | `huggingface.co/litert-community/Qwen2.5-1.5B-Instruct`, pinned commit |

Both download without a login. If no `url` is set, the app builds `https://huggingface.co/<modelId>/resolve/<commitHash>/<modelFile>`.

## Rules

- **CPU first.** The first entry in `defaultConfig.accelerators` is the default. Every model lists `"cpu,gpu"`, because Gemma-4 on the GPU of the Exynos test phone (Samsung A55) produces garbage. The accelerator is not yet chosen per device.
- **Text chat only.** `taskTypes` is `["llm_chat"]`. Image and audio support are not enabled.
- **No gated models.** A model that needs a Hugging Face account can't be used, because the app has no login.
- **Every model has a `tier`.** `"skills"` (answers with the Skill engine) or `"card_search"` (answers with card search). Preparation picks the model of the strongest tier the phone's RAM allows (8 GB or more: `skills`, 6–8 GB: `card_search`, below 6 GB: Tips only, nothing downloaded) that fits in free storage. A model without a tier is never picked by Preparation, only from "Advanced".
- **The size shown includes the embedding model.** Preparation shows and checks free space for `sizeInBytes` plus every `extraDataFiles` entry.

## Changing or self-hosting a model

1. Edit `model_allowlist.json`. To serve a file from another host (e.g. a government server), set `"url"` on the model. `sizeInBytes` must match the file, because the download progress and the size shown to the Citizen use it.
2. Run `./gradlew :app:testProdDebugUnitTest`. `BundledModelAllowlistTest` checks the list (expected model names, pinned Hugging Face URLs, CPU default). Update the test if the change is intended.
