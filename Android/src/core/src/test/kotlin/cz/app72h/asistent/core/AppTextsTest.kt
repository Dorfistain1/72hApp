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

/** The app's wording: active Knowledge Base, then the one built into the APK, never a key. */
class AppTextsTest {
  private val builtIn =
    testKnowledgeBase()
      .copy(
        appTexts =
          mapOf(
            "chat.send" to mapOf("cs" to "Odeslat", "en" to "Send"),
            "chat.copy" to mapOf("cs" to "Kopírovat", "en" to "Copy"),
            "answer.source" to mapOf("cs" to "Zdroj: {title}", "en" to "Source: {title}"),
          )
      )

  // A newer Release that renamed one text, lacks another and has some only in English.
  private val active =
    builtIn.copy(
      languages = listOf("cs", "en", "uk"),
      appTexts =
        mapOf(
          "chat.send" to mapOf("cs" to "Poslat", "en" to "Send", "uk" to "Надіслати"),
          "answer.source" to mapOf("en" to "Source: {title}"),
        ),
    )

  private fun texts(language: Language) = AppTexts(active, builtIn, language)

  @Test
  fun usesTheActiveKnowledgeBaseInTheCitizensLanguage() {
    assertEquals("Poslat", texts("cs").text("chat.send"))
    assertEquals("Надіслати", texts("uk").text("chat.send"))
  }

  @Test
  fun aMissingTranslationFallsBackToTheFallbackLanguage() {
    assertEquals("Source: {title}", texts("cs").text("answer.source"))
  }

  @Test
  fun aTextMissingFromTheActiveKnowledgeBaseComesFromTheBuiltInOne() {
    assertEquals("Kopírovat", texts("cs").text("chat.copy"))
    assertEquals("Copy", texts("uk").text("chat.copy"))
  }

  @Test
  fun aTextMissingEverywhereIsNeitherBlankNorItsKey() {
    val text = texts("cs").text("no.such.key")

    assertEquals(MISSING_APP_TEXT, text)
  }

  @Test
  fun fillsNamedPlaceholders() {
    assertEquals(
      "Zdroj: První pomoc",
      AppTexts(builtIn, builtIn, "cs").text("answer.source", "title" to "První pomoc"),
    )
  }

  @Test
  fun anUnknownPlaceholderStaysAsWritten() {
    assertEquals(
      "Source: {title}",
      AppTexts(builtIn, builtIn, "en").text("answer.source", "name" to "x"),
    )
  }

  @Test
  fun aValueIsNotSearchedForFurtherPlaceholders() {
    assertEquals(
      "Source: {title}",
      AppTexts(builtIn, builtIn, "en").text("answer.source", "title" to "{title}"),
    )
  }

  @Test
  fun theAssistantGetsTheBuiltInTextsTheActiveKnowledgeBaseLacks() {
    val kb = active.withBuiltInAppTexts(builtIn)

    assertEquals("Kopírovat", kb.appText("chat.copy", "cs")?.value)
    // A text the active Knowledge Base has stays as it is there, even in fewer languages.
    assertEquals("Poslat", kb.appText("chat.send", "cs")?.value)
    assertEquals("Source: {title}", kb.appText("answer.source", "cs")?.value)
  }

  @Test
  fun aDraftWithoutTheNoInformationTextGetsItFromTheAppInTheCitizensLanguage() {
    val draft = testKnowledgeBase().copy(appTexts = emptyMap())
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Upeč ho."))

    val answer = runSuspend {
      SkillAssistant(draft.withBuiltInAppTexts(testKnowledgeBase()), llm)
        .answer("Jak upéct chleba?", emptyList(), AnswerSettings(citizenLanguage = "cs"))
    }

    assertEquals("K tomu nemám informace.", answer.text)
  }
}
