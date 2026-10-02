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
)

data class CardVersion(
  val title: String,
  /** Markdown. */
  val body: String,
  /** Extra words embedded with the card to find it by meaning, e.g. a colloquial topic name. */
  val keywords: List<String>,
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
