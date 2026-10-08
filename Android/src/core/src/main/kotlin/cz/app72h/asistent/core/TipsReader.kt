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
 * The Knowledge Cards the Tips reader lists for [query], in the version for [citizenLanguage].
 *
 * A blank query lists every card, Tips first. Otherwise a card is found when each word of the query
 * is in its title, keywords or body, ignoring case and diacritics; cards found by the title come
 * first, then by the keywords, then by the body. Plain text search, so it works without the
 * Assistant.
 */
fun tipsReaderCards(
  kb: KnowledgeBase,
  query: String,
  citizenLanguage: Language,
): List<KnowledgeCard> {
  val words = searchable(query).split(WHITESPACE).filter { it.isNotEmpty() }
  if (words.isEmpty()) return kb.cards.sortedByDescending { it.isTip }
  return kb.cards
    .mapNotNull { card ->
      val version = kb.cardVersion(card, citizenLanguage).value
      val fields =
        listOf(version.title, version.keywords.joinToString(" "), version.body).map(::searchable)
      val all = fields.joinToString(" ")
      if (words.any { it !in all }) return@mapNotNull null
      // The first field holding any word of the query ranks the card.
      val rank = fields.indexOfFirst { field -> words.any { it in field } }
      card to rank
    }
    .sortedBy { it.second }
    .map { it.first }
}

private fun searchable(text: String): String = withoutDiacritics(text).lowercase()

private val WHITESPACE = Regex("\\s+")
