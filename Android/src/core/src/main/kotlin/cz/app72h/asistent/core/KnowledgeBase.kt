/*
 * Copyright 2026 The 72hApp Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package cz.app72h.asistent.core

import java.time.LocalDate

/** Language code as used in a snapshot, e.g. `cs` or `en`. */
typealias Language = String

enum class SnapshotKind {
  DRAFT,
  RELEASE,
}

/**
 * A validated Knowledge Base, loaded from one snapshot (see `contract/snapshot.md`).
 *
 * Every per-language value is looked up through [resolve], so a missing translation falls back to
 * the Fallback Language and then to any existing version, never to nothing.
 */
data class KnowledgeBase(
  val kind: SnapshotKind,
  /** Release number; null for a Draft. */
  val releaseNumber: Int?,
  /** Opaque content hash; two snapshots with the same hash have the same content. */
  val hash: String,
  /** Every language the Knowledge Base offers, in the order the Citizen sees them. */
  val languages: List<Language>,
  val fallbackLanguage: Language,
  val assistantInstructions: Map<Language, String>,
  /** App Text key → per-language text. */
  val appTexts: Map<String, Map<Language, String>>,
  val cards: List<KnowledgeCard>,
  val images: List<CardImage>,
  val needs: List<Need> = emptyList(),
) {
  /** Picks the version of [versions] for [citizenLanguage]; see [resolveLanguage]. */
  fun <T> resolve(versions: Map<Language, T>, citizenLanguage: Language): Localized<T>? =
    resolveLanguage(versions, citizenLanguage, fallbackLanguage, languages)

  fun assistantInstructions(citizenLanguage: Language): Localized<String>? =
    resolve(assistantInstructions, citizenLanguage)

  fun appText(key: String, citizenLanguage: Language): Localized<String>? =
    appTexts[key]?.let { resolve(it, citizenLanguage) }

  fun cardVersion(card: KnowledgeCard, citizenLanguage: Language): Localized<CardVersion> =
    // A valid card always has at least one version.
    resolve(card.versions, citizenLanguage)!!

  /**
   * The Sources of [cards] as the Citizen sees them, card by card in order, each once. Shown from
   * the cards' data under an answer and in the Tips reader; never part of what the Assistant gets.
   */
  fun sourcesOf(cards: List<KnowledgeCard>, citizenLanguage: Language): List<ShownSource> =
    cards
      .flatMap { it.sources }
      .map { source ->
        // A valid Source has a label in at least one language.
        ShownSource(resolve(source.labels, citizenLanguage)!!.value, source.url)
      }
      .distinct()

  /** The images attached to [card], in the card's order. */
  fun imagesOf(card: KnowledgeCard): List<CardImage> =
    card.imageIds.map { id -> images.first { it.id == id } }

  val tips: List<KnowledgeCard>
    get() = cards.filter { it.isTip }
}

data class KnowledgeCard(
  val id: String,
  /** Topic folder path in the Studio tree, outermost first, e.g. `["Blackout"]`. */
  val folder: List<String>,
  val isTip: Boolean,
  val imageIds: List<String>,
  val versions: Map<Language, CardVersion>,
  /** Where the card's guidance comes from; shown to the Citizen, never to the Assistant. */
  val sources: List<Source> = emptyList(),
  /** When an Author last checked the card's facts against its [sources]; null if never. */
  val verifiedOn: LocalDate? = null,
)

/** Where a Knowledge Card's guidance comes from, e.g. a handbook. */
data class Source(
  /** Per-language label, e.g. `HZS ČR: Příručka pro přežití`. */
  val labels: Map<Language, String>,
  /** http(s) address; opens only with an internet connection. */
  val url: String?,
)

/** A [Source] with its label in the Citizen's language. */
data class ShownSource(val label: String, val url: String?)

/** A kind of special situation that changes how guidance applies, e.g. limited mobility (ADR-0005). */
data class Need(
  val id: String,
  val names: Map<Language, String>,
  /** Per-language example profiles, one per line, e.g. `je mi 80`. */
  val descriptions: Map<Language, String>,
)

data class CardVersion(
  val title: String,
  /** Markdown. */
  val body: String,
  /** Extra words embedded with the card to find it by meaning, e.g. a colloquial topic name. */
  val keywords: List<String>,
  /** Need id → what this card means for someone with that Need; hidden unless the Citizen has it. */
  val needTexts: Map<String, String> = emptyMap(),
)

data class CardImage(
  val id: String,
  val url: String,
  /** Lowercase hex SHA-256 of the image file. */
  val sha256: String,
  val descriptions: Map<Language, String>,
)

/** A value together with the language it is actually written in. */
data class Localized<out T>(val language: Language, val value: T)
