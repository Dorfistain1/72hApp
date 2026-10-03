# Knowledge Cards are found by meaning, with an on-device embedding model

The card-search engine first found Knowledge Cards by keyword search (BM25 over titles, keywords and bodies). On the A55 it kept picking cards because of one common word that happened to be in their text: "bez" found the blackout card, "dál" found first aid, "make" found the blackout card again. Each fix was another stop word, and keyword search still could not tell that "nemáme co pít" is about drinking water when no Author had listed that phrase as a keyword. So cards are now found by meaning: an on-device embedding model turns each card and each question into a vector, and the closest cards are the relevant ones, as long as the question is closer to them than to any of a set of off-topic questions. Keyword search is removed, not kept as a fallback.

The model is **Granite Embedding 311M multilingual R2** (IBM, Apache-2.0), the int8 LiteRT-LM bundle from `litert-community`, about 330 MB. Czech is one of its 52 languages with extra training, it matches questions and cards across languages, and it downloads without a login, like the chat models. It runs on LiteRT-LM's `EmbeddingEngine`, which needs LiteRT-LM 0.17 and Kotlin 2.4.

Each phone computes the embeddings itself. Card embeddings are computed after Sync, and for the bundled Knowledge Base on first launch, then stored and reused until the card's text or the embedding model changes. The question is embedded when it is asked.

## Considered Options

- **Keep keyword search, add more stop words and keywords**: rejected; it fails on every common word in a card body and on every phrasing the Authors did not foresee.
- **Let the chat model pick the cards** (card titles in the prompt, the model chooses): rejected; it adds a second slow generation on the phone, and in #5 the small models did not follow instructions reliably.
- **EmbeddingGemma 300M**: rejected; its LiteRT files are gated on Hugging Face (anonymous download returns 401), and hosting a copy ourselves brings Gemma licence obligations.
- **Qwen3-Embedding 0.6B**: rejected; about 1.2 GB and GPU-only. **LFM2.5-Embedding 350M**: rejected; no Czech.
- **Embeddings computed in the Studio and shipped in the snapshot**: rejected; the vectors only fit the exact model file that made them, so the Studio, which has no backend (ADR-0002), would have to run the model for every Release, and a model update would need new Releases. Can be revisited for the bundled Knowledge Base only, built when the APK is built, if computing on first launch turns out too slow.

## Consequences

- Preparation downloads the embedding model together with the chat model, and the download size shown to the Citizen includes both.
- Card keywords stay in the snapshot contract, but now only add words to the text that is embedded. Authors no longer need to list every synonym; one topic per card matters more.
- Card bodies are split into one text per `##` section for search, and further where a section is longer than the model's 512-token input; a card scores as its best text.
- A card is relevant when the question is closer to it than to any of a fixed set of off-topic anchor questions (weather, films, small talk…), not when it passes one absolute similarity: in #20 correct cards and off-topic questions overlapped on absolute similarity, while the anchors separated them (41 of 42 questions right).
- Short questions ("Omdlel", "Nejde proud") are far from every section, and the model rates them closer to the off-topic anchors (#21). So when no section is relevant, each keyword (also without diacritics) is compared on its own, and a card counts when the question says almost the same as one of its keywords. Keywords are only the fallback, because short off-topic questions and follow-ups come close to short keywords too.
- The Skill engine (#7) and the Tips-only reader (#11) could use the same embeddings; that is decided in those tickets, not here.
