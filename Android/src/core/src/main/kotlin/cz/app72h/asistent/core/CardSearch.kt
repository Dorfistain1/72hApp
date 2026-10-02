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

import java.text.Normalizer
import kotlin.math.ln

data class ScoredCard(val card: KnowledgeCard, val score: Double)

/**
 * On-device keyword search over Knowledge Cards, BM25-style.
 *
 * Every language version of a card is indexed (title, keywords and body), so a question finds a
 * card even when the card is not translated into the Citizen's language. Keywords count three
 * times and titles twice, because Authors put the colloquial synonyms Citizens type into keywords.
 *
 * A card is relevant when it scores at least [minScore] and at least [relativeCutoff] of the best
 * card's score, so a card matching only a minor word of the question is left out.
 */
class CardSearch(
  knowledgeBase: KnowledgeBase,
  private val minScore: Double = 1.0,
  private val relativeCutoff: Double = 0.5,
) {
  private class IndexedCard(val card: KnowledgeCard, val termFrequencies: Map<String, Int>) {
    val length = termFrequencies.values.sum()
  }

  private val index =
    knowledgeBase.cards.map { card ->
      val terms = buildList {
        for (version in card.versions.values) {
          repeat(KEYWORD_WEIGHT) { version.keywords.forEach { addAll(terms(it)) } }
          repeat(TITLE_WEIGHT) { addAll(terms(version.title)) }
          addAll(terms(version.body))
        }
      }
      IndexedCard(card, terms.groupingBy { it }.eachCount())
    }

  private val averageLength = index.map { it.length }.average().takeIf { it > 0 } ?: 1.0

  private val documentFrequencies: Map<String, Int> =
    index.flatMap { it.termFrequencies.keys }.groupingBy { it }.eachCount()

  /** The relevant cards for [question], best first; empty when no card is relevant. */
  fun search(question: String): List<ScoredCard> {
    val queryTerms = terms(question).distinct()
    val scored =
      index
        .map { ScoredCard(it.card, score(it, queryTerms)) }
        .filter { it.score >= minScore }
        .sortedByDescending { it.score }
    val best = scored.firstOrNull()?.score ?: return emptyList()
    return scored.filter { it.score >= best * relativeCutoff }
  }

  private fun score(doc: IndexedCard, queryTerms: List<String>): Double =
    queryTerms.sumOf { term ->
      val tf = doc.termFrequencies[term] ?: return@sumOf 0.0
      val df = documentFrequencies.getValue(term)
      val idf = ln(1 + (index.size - df + 0.5) / (df + 0.5))
      val lengthNorm = 1 - B + B * doc.length / averageLength
      idf * tf * (K1 + 1) / (tf + K1 * lengthNorm)
    }

  private companion object {
    const val K1 = 1.2
    const val B = 0.75
    const val KEYWORD_WEIGHT = 3
    const val TITLE_WEIGHT = 2
  }
}

/**
 * Splits [text] into search terms: lowercase, without diacritics, without stop words, and with
 * common Czech and English endings removed, so "elektřiny" and "elektřina" are the same term.
 */
internal fun terms(text: String): List<String> =
  Normalizer.normalize(text.lowercase(), Normalizer.Form.NFD)
    .replace(DIACRITICS, "")
    .split(NON_WORD)
    .filter { it.isNotEmpty() && it !in STOP_WORDS }
    .map(::stem)

private val DIACRITICS = Regex("\\p{Mn}+")
private val NON_WORD = Regex("[^\\p{L}\\p{N}]+")

/** Tried longest first, so the longest matching ending is removed. */
private val ENDINGS =
  listOf(
      // Czech, without diacritics.
      "atech", "etem", "ovi", "ech", "ich", "ych", "ami", "emi", "imi", "ymi", "ove", "ova",
      "ovy", "um", "em", "om", "ou", "ho", "mu", "a", "e", "i", "o", "u", "y",
      // English.
      "ing", "ed", "es", "s",
    )
    .sortedByDescending { it.length }

private const val MIN_STEM_LENGTH = 3

private fun stem(word: String): String {
  val ending =
    ENDINGS.firstOrNull { word.endsWith(it) && word.length - it.length >= MIN_STEM_LENGTH }
      ?: return word
  return word.dropLast(ending.length)
}

/** Words that say nothing about the topic of a question, without diacritics. */
private val STOP_WORDS =
  setOf(
    // Czech.
    "a", "aby", "ale", "ani", "bez", "by", "byl", "co", "do", "i", "jak", "je", "jeho", "jen",
    "jsem",
    "jsi", "jsme", "jsou", "k", "kde", "kdy", "kdyz", "ktera", "ktere", "ktery", "mam", "me",
    "mi", "mne", "mu", "muj", "na", "nebo", "o", "od", "po", "pro", "pri", "s", "se", "si", "ta",
    "tak", "tam", "to", "ten", "u", "uz", "v", "ve", "z", "za", "ze", "delat", "udelat", "mohu",
    "muzu", "musim", "mel", "mela", "bych",
    // Czech follow-up words: "A co dál?" continues the last answer's topic, see
    // CardSearchAssistant. The first-aid sample card says "a dál hlídej dýchání".
    "dal", "dale", "dalsi", "pak", "potom", "proc", "jeste",
    // Generic Czech verbs.
    "chci", "chtel", "chtela", "vedet", "zkusit", "potrebuju", "potrebuji",
    // English.
    "an", "the", "is", "are", "am", "my", "to", "of", "in", "on", "at", "and", "or", "what",
    "how", "do", "does", "should", "can", "it", "if", "when", "where", "there", "this", "that",
    "for", "with", "without", "be", "have", "has", "you", "your", "we", "our", "us", "get", "i",
    // English follow-up words.
    "next", "then", "why", "else", "more",
    // Generic English verbs: "make" alone found the blackout card's "make calls only when
    // necessary".
    "make", "made", "want", "know", "try", "go", "let", "like", "need", "would", "could",
  )
