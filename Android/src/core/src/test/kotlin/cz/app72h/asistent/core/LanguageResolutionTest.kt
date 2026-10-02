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
import org.junit.Assert.assertNull
import org.junit.Test

/** Citizen's language → Fallback Language → any existing version. */
class LanguageResolutionTest {
  // Languages cs, en, uk; Fallback Language en.
  private val kb =
    (loadSnapshot(fixtureText("valid/full.json")) as SnapshotResult.Loaded).knowledgeBase
  private val firstAid = kb.cards.first { it.id == "first-aid" } // cs + en
  private val emergencyKit = kb.cards.first { it.id == "emergency-kit" } // cs only

  @Test
  fun usesTheCitizensLanguageWhenItExists() {
    assertEquals(Localized("cs", "První pomoc"), kb.cardVersion(firstAid, "cs").map { it.title })
    assertEquals(Localized("uk", "Надіслати"), kb.appText("chat.send", "uk"))
  }

  @Test
  fun fallsBackToTheFallbackLanguage() {
    assertEquals(Localized("en", "First aid"), kb.cardVersion(firstAid, "uk").map { it.title })
    assertEquals(Localized("en", "New conversation"), kb.appText("chat.newConversation", "uk"))
    assertEquals("en", kb.assistantInstructions("uk")?.language)
  }

  @Test
  fun fallsBackToAnyExistingVersion() {
    assertEquals(
      Localized("cs", "Evakuační zavazadlo"),
      kb.cardVersion(emergencyKit, "en").map { it.title },
    )
    assertEquals(Localized("cs", "Tísňová čísla"), kb.appText("emergency.title", "uk"))
  }

  @Test
  fun anyExistingVersionFollowsTheSnapshotsLanguageOrder() {
    val versions = mapOf("uk" to "uk text", "cs" to "cs text")

    assertEquals(
      Localized("cs", "cs text"),
      resolveLanguage(
        versions,
        citizenLanguage = "de",
        fallbackLanguage = "en",
        languageOrder = listOf("cs", "en", "uk"),
      ),
    )
  }

  @Test
  fun anUnknownAppTextHasNoValue() {
    assertNull(kb.appText("no.such.key", "cs"))
  }

  private fun <T, R> Localized<T>.map(f: (T) -> R) = Localized(language, f(value))
}
