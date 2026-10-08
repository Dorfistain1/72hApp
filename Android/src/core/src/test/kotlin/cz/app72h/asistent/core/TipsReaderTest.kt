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

class TipsReaderTest {
  private val kb = testKnowledgeBase(listOf(BLACKOUT, WATER, FIRST_AID, EMERGENCY_KIT.asTip()))

  private fun search(query: String, language: Language = "cs") =
    tipsReaderCards(kb, query, language).map { it.id }

  @Test
  fun anEmptyQueryListsTipsFirstThenTheOtherCards() {
    assertEquals(listOf("emergency-kit", "blackout", "water", "first-aid"), search(""))
    assertEquals(search(""), search("   "))
  }

  @Test
  fun findsACardByItsTitle() {
    assertEquals(listOf("water"), search("pitná"))
  }

  @Test
  fun findsACardByItsKeywordsAndBody() {
    assertEquals(listOf("blackout"), search("tma"))
    assertEquals(listOf("first-aid"), search("stabilizované"))
  }

  @Test
  fun ignoresCaseAndDiacritics() {
    assertEquals(listOf("blackout"), search("VYPADEK"))
    assertEquals(listOf("water"), search("pitna voda"))
  }

  @Test
  fun everyWordOfTheQueryMustBeFound() {
    assertEquals(listOf("first-aid"), search("zavolej dýchá"))
    assertEquals(emptyList<String>(), search("zavolej tma"))
  }

  @Test
  fun titleMatchesComeFirstThenKeywordsThenBody() {
    fun cardWith(id: String, title: String, keyword: String, body: String) =
      card(id = id, versions = mapOf("cs" to CardVersion(title, body, listOf(keyword))))
    val inBody = cardWith("in-body", title = "Teplo", keyword = "zima", body = "Svíčky a sirky.")
    val inKeyword = cardWith("in-keyword", title = "Světlo", keyword = "svíčky", body = "Baterky.")
    val inTitle = cardWith("in-title", title = "Svíčky", keyword = "oheň", body = "Pozor na požár.")
    val kb = testKnowledgeBase(listOf(inBody, inKeyword, inTitle))
    assertEquals(
      listOf("in-title", "in-keyword", "in-body"),
      tipsReaderCards(kb, "svicky", "cs").map { it.id },
    )
  }

  @Test
  fun searchesTheVersionInTheCitizensLanguage() {
    assertEquals(listOf("water"), search("drinking", language = "en"))
    assertEquals(emptyList<String>(), search("drinking", language = "cs"))
    // The kit exists in Czech only, so an English reader searches its Czech version.
    assertEquals(listOf("emergency-kit"), search("powerbanku", language = "en"))
  }

  @Test
  fun nothingFoundGivesNoCards() {
    assertEquals(emptyList<String>(), search("zemětřesení"))
  }

  private fun KnowledgeCard.asTip() = copy(isTip = true)
}
