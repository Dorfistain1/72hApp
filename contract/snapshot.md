# Knowledge Base snapshot, format 2

A snapshot is one JSON file holding the whole Knowledge Base: a Draft or a Release. The Studio exports it, the app loads it. This file and the fixtures next to it are the contract between the two (test seam A in the spec, issue #1).

- `fixtures/valid/`: snapshots every validator must accept. The Studio's export must produce snapshots like these.
- `fixtures/invalid/`: snapshots every validator must reject. Each one breaks one rule, except `no-languages.json`, whose one change breaks several rules at once.

Validation runs in two passes. First the shape: valid JSON, a supported `formatVersion`, no unknown fields, every value of the right type. If the shape is wrong, only shape errors are reported. Otherwise every rule below is checked and every broken rule is reported, not just the first. Each error starts with the path to the problem, e.g. `cards[0].images[0]: no image with id "cpr" in images`.

The app's validator is `loadSnapshot` in `Android/src/core` (`cz.app72h.asistent.core`). Its tests run every fixture here: `./gradlew :core:test` from `Android/src`.

The Studio's validator is `validateSnapshot` in `Studio/src/core/snapshot.ts`, with the same rules and messages; its tests (`Studio/test/draftExport.test.ts`, `npm test`) run every fixture too. The Studio checks every snapshot it exports with it.

`fixtures/expected-errors.json` names, for each invalid fixture, part of the error both validators must report for it. A new invalid fixture needs an entry there, or both tests fail.

Format 2 added Sources, Verified on, Needs and Need texts (ADR-0005). Format 1 is no longer accepted anywhere: no Citizen had the app yet.

## Example

```json
{
  "formatVersion": 2,
  "kind": "release",
  "releaseNumber": 3,
  "hash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "languages": ["cs", "en"],
  "fallbackLanguage": "en",
  "assistantInstructions": { "cs": "…", "en": "…" },
  "appTexts": {
    "chat.send": { "cs": "Odeslat", "en": "Send" }
  },
  "images": [
    {
      "id": "recovery-position",
      "url": "https://images.example.org/recovery-position.png",
      "sha256": "2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae",
      "description": { "cs": "Stabilizovaná poloha", "en": "Recovery position" }
    }
  ],
  "needs": [
    {
      "id": "limited-mobility",
      "name": { "cs": "Omezená pohyblivost", "en": "Limited mobility" },
      "description": { "cs": "je mi 80\nchodím o holi\njsem po operaci kyčle", "en": "I am 80\nI walk with a stick" }
    }
  ],
  "cards": [
    {
      "id": "first-aid",
      "folder": ["Health", "First aid"],
      "isTip": false,
      "images": ["recovery-position"],
      "sources": [
        { "label": { "cs": "Příručka první pomoci, ČČK", "en": "First aid handbook, Czech Red Cross" }, "url": "https://www.cervenykriz.eu/" },
        { "label": { "cs": "Kurz první pomoci, 2025" } }
      ],
      "verifiedOn": "2026-03-14",
      "versions": {
        "cs": {
          "title": "První pomoc",
          "body": "## Kroky\n\n1. Zavolej **155**.",
          "keywords": ["první pomoc", "zranění"],
          "needTexts": { "limited-mobility": "Když nemůžeš pokleknout, volej **155** a řiď se dispečerem." }
        },
        "en": { "title": "First aid", "body": "## Steps\n\n1. Call **155**.", "keywords": ["first aid", "injury"], "needTexts": {} }
      }
    }
  ]
}
```

## Fields

Every field is required unless marked optional. Unknown fields are errors, so a misspelt field never disappears silently; adding a field means a new format version.

| Field | Type | Rules |
|---|---|---|
| `formatVersion` | integer | `2`. The app rejects any other version, checked before anything else. |
| `kind` | string | `"draft"` or `"release"`. |
| `releaseNumber` | integer | Release only, `≥ 0`; must be absent or `null` for a Draft. `0` is reserved for the sample Knowledge Base built into the APK before any real Release exists. |
| `hash` | string | `"sha256:"` + 64 lowercase hex digits. Identifies the content: equal hashes mean equal content, which is how Sync tells whether anything changed. The Studio's export computes it (SHA-256 of the snapshot's JSON without `hash`, every object's keys sorted, no spaces); the app only compares it, never recomputes it. The team sees its first 8 hex digits, in the Studio and in the `dev` app. |
| `languages` | list of strings | At least one, no duplicates. Codes like `cs`, `en`, `uk` (2–3 lowercase letters, optionally `-` and a 2-letter region, e.g. `pt-BR`). The order is the order of the language picker. |
| `fallbackLanguage` | string | One of `languages`. |
| `assistantInstructions` | language → string | At least one language. Text must not be empty. |
| `appTexts` | key → (language → string) | May be empty. Each key exists in at least one language; texts must not be empty. A text may hold named placeholders the app fills in, e.g. `Source: {title}`; keep them as written in every language. |
| `images` | list of Image | May be empty. |
| `needs` | list of Need | May be empty. |
| `cards` | list of Knowledge Card | May be empty. |

Wherever a map is keyed by language, every key must be in `languages`. Missing languages are fine: that is what language resolution is for.

### Image

| Field | Type | Rules |
|---|---|---|
| `id` | string | Unique among images. Lowercase letters, digits and single hyphens (`recovery-position`), because the phone stores the image under this name. |
| `url` | string | `http://` or `https://`. Where Sync downloads the image from. |
| `sha256` | string | 64 lowercase hex digits: the SHA-256 of the image file. |
| `description` | language → string | May be empty. Texts must not be empty. |

### Need

A kind of special situation that changes how guidance applies, e.g. limited mobility (ADR-0005). Cards hold their own text for it in `needTexts`.

| Field | Type | Rules |
|---|---|---|
| `id` | string | Unique among Needs. Same character rules as image ids. |
| `name` | language → string | At least one language. Texts must not be empty. What the Citizen ticks in "My needs". |
| `description` | language → string | Example profiles, one per line (`je mi 80`, `chodím o holi`); the app pre-ticks the Need when the Citizen Profile is close in meaning to any of them. May be empty; texts must not be empty. |

### Knowledge Card

| Field | Type | Rules |
|---|---|---|
| `id` | string | Unique among cards. Same character rules as image ids. |
| `folder` | list of strings | Topic folder path in the Studio tree, outermost first. `[]` means directly under Knowledge Cards. Names must not be empty. |
| `isTip` | boolean | Whether the card is a Tip. |
| `images` | list of strings | Image ids, in display order. Each must exist in `images`, none twice. |
| `sources` | list of Source | Where the card's guidance comes from. May be empty. The app shows them under an answer from the card; the Assistant never sees them. |
| `verifiedOn` | string | Optional (absent or `null`). The date an Author last checked the card's facts against its Sources, `YYYY-MM-DD` (`2026-03-14`), a day that exists. |
| `versions` | language → Card Version | At least one language. |

### Source

| Field | Type | Rules |
|---|---|---|
| `label` | language → string | At least one language. Texts must not be empty. E.g. `HZS ČR: Příručka pro přežití`. |
| `url` | string | Optional (absent or `null`). `http://` or `https://`. Opens only with an internet connection. |

### Card Version

| Field | Type | Rules |
|---|---|---|
| `title` | string | Not empty. |
| `body` | string | Markdown. Not empty. |
| `keywords` | list of strings | Extra words added to the text the app embeds to find the card by meaning (ADR-0004), e.g. a colloquial name of the topic. Each keyword also finds the card on its own when a short question says almost the same, e.g. "omdlel" or "nejde proud". Not a keyword index: a longer question finds the card without sharing a word with it. May be empty; entries must not be empty. |
| `needTexts` | Need id → string | What this card means for someone with that Need, in this version's language; hidden unless the Citizen has confirmed the Need. Each id must exist in `needs`; texts must not be empty. May be empty. |

## Language resolution

Every per-language value (card version, App Text, Assistant Instructions, image description, Source label, Need name and description) is chosen the same way:

1. the Citizen's language, if that version exists;
2. else the Fallback Language;
3. else any existing version: the first one in `languages` order.

In the app this is `resolveLanguage` / `KnowledgeBase.resolve`, which also returns the language actually used.

## On the phone

The APK build fetches the latest Release and bundles it in the assets at `knowledge_base/snapshot.json`, with its images at `knowledge_base/images/<image id>` (no file extension); the build fails if it does not validate. The APK also holds the sample Knowledge Base, Release 0, at `knowledge_base_sample/` in the same layout (in the sources: `Android/src/app/src/main/assets/knowledge_base_sample/`). The sample holds sample Knowledge Cards, marked `[UKÁZKA]` / `[SAMPLE]` with ids starting `sample-`, and every App Text the app shows, in cs and en (the keys are `AppText` in the app). The app answers from the sample while no Release is bundled, and an App Text missing from any other Knowledge Base is taken from it.

## Where the apps Sync from

Snapshots are Firestore documents in the collection `snapshots`, readable by anyone without signing in. Each has a `hash` field (the snapshot's `hash`) and a `snapshot` field (the snapshot's JSON as text), so Sync first reads only the hash (`?mask.fieldPaths=hash`) and downloads the rest only when it differs.

- `snapshots/draft`: the Draft, which the Studio exports a moment after every change. Only the `dev` app Syncs it. Unfinished items (a card version with no title or body, an App Text with no text) are left out; empty Assistant Instructions stop the export. A Need with no name, blank Need texts and the texts of a deleted Need are left out too; the card keeps those texts in the Draft.
- `snapshots/release`: the latest Release (`kind` `release`, numbered 1, 2, 3…), written only when a Publisher cuts one; it also has a `releaseNumber` field. The `prod` app checks its hash at launch and asks the Citizen before Syncing it; the APK build bundles it. Unfinished items are left out as for the Draft. Every Release also stays, never changed, in `releases/<number>` (members only).
