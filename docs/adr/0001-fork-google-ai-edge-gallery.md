# Fork Google AI Edge Gallery instead of building a new app

The Assistant must run fully offline on ordinary phones, because in a Crisis such as a blackout there is no internet. Google AI Edge Gallery (Apache-2.0, Android, Kotlin/Compose) already runs Gemma-4 on-device via LiteRT-LM, with function calling, Skills, model download and a chat UI, so we fork it and strip everything but the chat rather than build from scratch. The cost is an Android-only codebase shaped by Google's architecture; the iOS Edge Gallery is closed-source, so there is no iOS version.

## Consequences

- The fork lives in the private `72hApp` repo with Google's history kept under an `upstream` remote (not a GitHub fork, which would have to stay public). `LICENSE-APACHE-2.0` and `NOTICE` must be kept: Google's Apache-2.0 code cannot be relicensed, only our own changes carry the CC BY-NC-SA terms in `LICENSE`.
- Two answer engines are kept side by side to compare: Gemma-4 using Knowledge Cards converted to Skills, and a smaller model (Qwen2.5-1.5B / Gemma3-1B) with our own keyword search over Knowledge Cards. Edge Gallery has no retrieval, so the latter is new code.
- The model list is bundled in the app instead of fetched from Google's GitHub, and HuggingFace login is removed; only ungated (or self-hosted) models are offered, so the Citizen never needs an account.
- Non-goals, rejected permanently rather than deferred: voice, image or video input/output (the Assistant is text only), and a translation layer around the model (Gemma-4 answers in the Citizen's language directly). Edge Gallery code for these is removed, not kept dormant.
