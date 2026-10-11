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

/**
 * Suggests the Needs a Citizen Profile implies (ADR-0005), with the embedding model card search
 * uses. A Need's description is a list of short example profiles, one per line, in any language
 * ("je mi 80", "chodím o holi"); the profile matches the Need when one of its sentences, or the
 * whole profile, is at least [threshold] similar to any of them. Sentences count on their own
 * because a profile mentions many things, and "je mi 80" is lost inside all of them.
 *
 * The example profiles are embedded once per matcher; those of Needs a match is no longer given,
 * e.g. after a Sync changed them, are forgotten.
 */
class NeedMatcher(
  private val embedder: TextEmbedder,
  private val threshold: Double = NEED_MATCH_THRESHOLD,
) {
  private val examples = HashMap<String, FloatArray>()

  /** The ids of the [needs] that [profileText] matches; empty for a blank profile. */
  suspend fun match(profileText: String, needs: List<Need>): Set<String> {
    val pieces = profilePieces(profileText)
    if (pieces.isEmpty()) return emptySet()
    val current = needs.flatMap(::exampleProfiles).toSet()
    synchronized(examples) { examples.keys.retainAll(current) }
    val vectors = pieces.map { embedder.embed(it) }
    return needs
      .filter { need ->
        exampleProfiles(need).any { example ->
          val vector = exampleVector(example)
          vectors.any { dot(it, vector) >= threshold }
        }
      }
      .mapTo(mutableSetOf()) { it.id }
  }

  private suspend fun exampleVector(example: String): FloatArray =
    synchronized(examples) { examples[example] }
      ?: embedder.embed(example).also { synchronized(examples) { examples[example] = it } }
}

/**
 * How similar a profile sentence must be to a Need's example profile to tick the Need. A first
 * guess, between a related question and a keyword that says the same (#21); to be tuned with
 * Personas in Test Runs.
 */
const val NEED_MATCH_THRESHOLD = 0.85

/** Every example profile of [need], one per line of its description in any language, each once. */
internal fun exampleProfiles(need: Need): List<String> =
  need.descriptions.values.flatMap { it.lines() }.map { it.trim() }.filter { it.isNotEmpty() }.distinct()

/** The whole profile and each of its sentences or comma-separated parts, each once. */
internal fun profilePieces(text: String): List<String> {
  val whole = text.trim()
  if (whole.isEmpty()) return emptyList()
  val parts = whole.split(PROFILE_SEPARATOR).map { it.trim() }.filter { it.isNotEmpty() }
  return (listOf(whole) + parts).distinct()
}

private val PROFILE_SEPARATOR = Regex("[.!?;,\\n]+")

private fun dot(a: FloatArray, b: FloatArray): Double {
  var sum = 0.0
  for (i in a.indices) sum += a[i] * b[i]
  return sum
}

/** A card's text for one confirmed Need, with the Need's name in the same language. */
data class NeedText(val needName: String, val text: String)

/**
 * The texts [version] of a card holds for the confirmed [needIds], in the Knowledge Base's order of
 * Needs, each named in the version's language. Shown in the card and given to the Assistant; texts
 * for Needs the Citizen has not confirmed never are.
 */
fun KnowledgeBase.needTexts(version: Localized<CardVersion>, needIds: Set<String>): List<NeedText> =
  needs
    .filter { it.id in needIds }
    .mapNotNull { need ->
      val text = version.value.needTexts[need.id] ?: return@mapNotNull null
      // A valid Need has a name in at least one language.
      NeedText(resolve(need.names, version.language)!!.value, text.trim())
    }

/** Appends each of [texts] as a section of the card, headed by the Need's name. */
internal fun StringBuilder.appendNeedTexts(texts: List<NeedText>) {
  for (needText in texts) append("\n\n## ").append(needText.needName).append("\n\n").append(needText.text)
}
