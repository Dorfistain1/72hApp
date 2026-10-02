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

import org.junit.Assert.assertEquals
import org.junit.Test

/** On-device keyword search: which Knowledge Cards a Citizen's question finds. */
class CardSearchTest {
  private val search = CardSearch(testKnowledgeBase())

  private fun found(question: String) = search.search(question).map { it.card.id }

  @Test
  fun aSynonymKeywordFindsTheCard() {
    assertEquals("blackout", found("Nejde mi elektřina, co mám dělat?").first())
    assertEquals("blackout", found("We have a power cut").first())
    assertEquals("first-aid", found("Soused omdlel").first())
    assertEquals("first-aid", found("my neighbour fainted").first())
  }

  @Test
  fun aWordFromTheTitleFindsTheCard() {
    assertEquals("blackout", found("výpadek proudu").first())
    assertEquals("water", found("Where do I get drinking water?").first())
  }

  @Test
  fun aWordFromTheBodyFindsTheCard() {
    assertEquals("blackout", found("Mám otevřít ledničku?").first())
    assertEquals("first-aid", found("recovery position").first())
  }

  @Test
  fun czechWordFormsAndMissingDiacriticsStillMatch() {
    // "elektřiny" vs the keyword "elektřina", "vodu" vs "voda", typed without diacritics.
    assertEquals("blackout", found("Jsme bez elektriny").first())
    assertEquals("water", found("Kde vezmu pitnou vodu").first())
  }

  @Test
  fun everyLanguageVersionIsSearched() {
    // The emergency kit exists in Czech only, but a Czech question finds it from any app language.
    assertEquals("emergency-kit", found("Co si sbalit do batohu?").first())
  }

  @Test
  fun anUnrelatedQuestionFindsNothing() {
    assertEquals(emptyList<String>(), found("Jak upéct chleba?"))
    assertEquals(emptyList<String>(), found("What is the capital of France?"))
    assertEquals(emptyList<String>(), found("Co mám dělat?"))
  }

  @Test
  fun aCardMatchingOnlyAMinorWordIsDropped() {
    // "světlo" is in the blackout card's body, but the question is about first aid.
    assertEquals(listOf("first-aid"), found("Omdlel, nereaguje a nedýchá, svítím si světlem"))
  }
}
