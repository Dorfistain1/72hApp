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

import java.security.MessageDigest

data class ScoredCard(
  val card: KnowledgeCard,
  /** Cosine similarity of the card's closest text to the question. */
  val score: Double,
  /** [score] minus the similarity of the closest off-topic anchor; relevant from minRelevance. */
  val relevance: Double,
)

/**
 * On-device search of Knowledge Cards by meaning (ADR-0004): every card and every question is
 * embedded, and a card scores the cosine similarity of its closest embedded text to the question.
 *
 * Every language version of a card is embedded, split into one text per `##` section of its body,
 * and further when a section is too long for the model; each text carries the version's title and
 * keywords. So a question finds a card in any language, by the section that answers it.
 *
 * A card is relevant when it is closer to the question than any off-topic anchor is, by at least
 * [minRelevance]: a fixed set of questions no card answers, so "is this question about a card at
 * all" does not hang on one absolute similarity (#20).
 *
 * Built by [prepare], which reuses the embeddings in an [EmbeddingStore].
 */
class CardSearch
private constructor(
  private val embedder: TextEmbedder,
  private val cards: List<Pair<KnowledgeCard, List<FloatArray>>>,
  private val anchors: List<FloatArray>,
  private val minRelevance: Double,
) {
  /** The relevant cards for [question], best first; empty when no card is relevant. */
  suspend fun search(question: String): List<ScoredCard> {
    val vector = embedder.embed(question)
    val offTopic = anchors.maxOfOrNull { dot(it, vector) } ?: Double.NEGATIVE_INFINITY
    return cards
      .map { (card, vectors) ->
        val score = vectors.maxOf { dot(it, vector) }
        ScoredCard(card, score, score - offTopic)
      }
      .filter { it.relevance >= minRelevance }
      .sortedByDescending { it.score }
  }

  companion object {
    /**
     * Embeds the cards of [knowledgeBase] and the [OFF_TOPIC_ANCHORS] with [embedder]. A text already in
     * [store] for the same card, model and text is not embedded again; the store is left holding
     * exactly the embeddings of this Knowledge Base, so those of deleted or changed cards go.
     *
     * [onProgress] gets the number of texts done and the number of texts to embed.
     */
    suspend fun prepare(
      knowledgeBase: KnowledgeBase,
      embedder: TextEmbedder,
      store: EmbeddingStore,
      /** How much closer than any off-topic anchor a card must be; 0 per #20, to re-measure. */
      minRelevance: Double = 0.0,
      onProgress: (done: Int, total: Int) -> Unit = { _, _ -> },
    ): CardSearch {
      val stored = store.load()
      val texts =
        knowledgeBase.cards.map { card -> card to card.versions.values.flatMap(::embeddedTexts) }
      val keyed =
        texts.map { (card, cardTexts) ->
          card to cardTexts.map { key("card:${card.id}", embedder.modelId, it) to it }
        }
      val anchorKeyed = OFF_TOPIC_ANCHORS.map { key("anchor", embedder.modelId, it) to it }
      val all = (keyed.flatMap { it.second } + anchorKeyed).toMap()
      val missing = all.filterKeys { it !in stored }

      val vectors = HashMap<String, FloatArray>()
      var done = 0
      for ((key, text) in missing) {
        onProgress(done, missing.size)
        vectors[key] = embedder.embed(text)
        done++
      }
      onProgress(done, missing.size)

      fun vector(key: String) = vectors[key] ?: stored.getValue(key)
      val cards = keyed.map { (card, cardTexts) -> card to cardTexts.map { vector(it.first) } }
      val anchorVectors = anchorKeyed.map { vector(it.first) }

      if (missing.isNotEmpty() || stored.keys != all.keys) {
        store.save(all.keys.associateWith(::vector))
      }
      return CardSearch(embedder, cards, anchorVectors, minRelevance)
    }
  }
}

/**
 * The texts embedded for one card version: its body split into sections, each with the title and
 * keywords, which tell the model what the section is about.
 */
internal fun embeddedTexts(version: CardVersion): List<String> {
  val header = buildString {
    append(version.title)
    if (version.keywords.isNotEmpty()) append('\n').append(version.keywords.joinToString(", "))
  }
  val sections =
    version.body
      .split(SECTION_START)
      .map { it.trim() }
      .filter { it.isNotEmpty() }
      // The title and keywords take part of the model's input too.
      .flatMap { chunks(it, (MAX_TEXT_CHARS - header.length).coerceAtLeast(MIN_SECTION_CHARS)) }
  return if (sections.isEmpty()) listOf(header) else sections.map { "$header\n\n$it" }
}

/**
 * Splits [text] into pieces of at most [max] characters: at paragraphs, then lines, then
 * sentences, then words, and only as a last resort inside a word.
 */
internal fun chunks(text: String, max: Int, separators: List<String> = SEPARATORS): List<String> {
  if (text.length <= max) return listOf(text)
  val separator = separators.firstOrNull { it in text }
    ?: return text.chunked(max)
  val pieces = text.split(separator).filter { it.isNotBlank() }
  val result = mutableListOf<String>()
  var current = ""
  for (piece in pieces.flatMap { chunks(it.trim(), max, separators.drop(1)) }) {
    val joined = if (current.isEmpty()) piece else current + separator + piece
    if (joined.length <= max) {
      current = joined
    } else {
      if (current.isNotEmpty()) result += current
      current = piece
    }
  }
  if (current.isNotEmpty()) result += current
  return result
}

private val SECTION_START = Regex("(?m)^(?=## )")

private val SEPARATORS = listOf("\n\n", "\n", ". ", " ")

/**
 * The longest text embedded as one, title and keywords included. The model reads at most 512
 * tokens; Czech takes about one token per three characters, which leaves a margin.
 */
internal const val MAX_TEXT_CHARS = 1200

/** Body pieces stay at least this long even under a very long title and keyword list. */
private const val MIN_SECTION_CHARS = 300

/** The store key of the embedding of [text] made by [modelId], for [owner] (a card or anchor). */
private fun key(owner: String, modelId: String, text: String): String {
  val digest = MessageDigest.getInstance("SHA-256").digest("$modelId\n$text".toByteArray())
  return "$owner:" + digest.joinToString("") { "%02x".format(it) }
}

private fun dot(a: FloatArray, b: FloatArray): Double {
  var sum = 0.0
  for (i in a.indices) sum += a[i] * b[i]
  return sum
}

/**
 * Questions no Knowledge Card answers, in Czech and English, as the reference for "off-topic"
 * (#20). They are about everyday topics far from any crisis, so a crisis question is closer to
 * its card than to any of them.
 */
internal val OFF_TOPIC_ANCHORS =
  listOf(
    "Jaké bude zítra počasí?", "What's the weather like tomorrow?",
    "Doporuč mi nějaký dobrý film", "Recommend me a good movie",
    "Kolik je hodin?", "What time is it?",
    "Jak se máš?", "How are you?",
    "Přelož mi tuhle větu do angličtiny", "Translate this sentence into Czech",
    "Jak funguje fotosyntéza?", "How does photosynthesis work?",
    "Kdo je nejlepší hokejista?", "Who is the best tennis player?",
    "Řekni mi vtip", "Tell me a joke",
    "Jak se naučit programovat?", "How do I learn to code?",
    "Kde koupím levné boty?", "Where can I buy cheap shoes?",
  )
