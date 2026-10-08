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

/** The language picker: the languages of the snapshot, and which one the Citizen uses. */
class AppLanguageTest {
  private val kb = testKnowledgeBase() // cs, en; Fallback Language en

  @Test
  fun thePickedLanguageWins() {
    assertEquals("en", citizenLanguage(picked = "en", phoneLanguage = "cs", kb))
  }

  @Test
  fun withNothingPickedThePhonesLanguageIsUsed() {
    assertEquals("cs", citizenLanguage(picked = null, phoneLanguage = "cs", kb))
    // Not offered, but kept: language resolution falls back from it.
    assertEquals("de", citizenLanguage(picked = null, phoneLanguage = "de", kb))
  }

  @Test
  fun aPickedLanguageTheKnowledgeBaseNoLongerHasIsIgnored() {
    assertEquals("cs", citizenLanguage(picked = "uk", phoneLanguage = "cs", kb))
  }

  @Test
  fun thePickerOffersTheSnapshotsLanguagesInOrder() {
    assertEquals(listOf("cs", "en"), languageChoices(kb).map { it.language })
  }

  @Test
  fun eachLanguageIsNamedInItself() {
    assertEquals(listOf("Čeština", "English"), languageChoices(kb).map { it.name })
  }

  @Test
  fun thePickerMarksTheLanguageTheAppShows() {
    assertEquals("cs", shownLanguage("cs", kb))
    // A phone language the snapshot lacks shows the Fallback Language.
    assertEquals("en", shownLanguage("de", kb))
  }
}
