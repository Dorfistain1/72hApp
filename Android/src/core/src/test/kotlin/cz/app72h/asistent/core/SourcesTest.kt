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
import org.junit.Assert.assertFalse
import org.junit.Test

/** The Sources the app shows under an answer and in the Tips reader, from the cards' data. */
class SourcesTest {
  private val kb = testKnowledgeBase()

  @Test
  fun listsEachSourceByItsLabelInTheCitizensLanguageWithItsAddress() {
    assertEquals(
      listOf(
        ShownSource("HZS ČR: Survival handbook", "https://www.hzscr.cz/prirucka"),
        // In Czech only, so shown in Czech.
        ShownSource("Leták města Plzně", null),
      ),
      kb.sourcesOf(listOf(BLACKOUT), "en"),
    )
  }

  @Test
  fun listsTheSourcesOfEverySourceCardInOrderEachOnce() {
    val water = WATER.copy(sources = listOf(HANDBOOK, Source(mapOf("cs" to "SZÚ"), null)))

    assertEquals(
      listOf("HZS ČR: Příručka pro přežití", "Leták města Plzně", "SZÚ"),
      kb.sourcesOf(listOf(BLACKOUT, water), "cs").map { it.label },
    )
  }

  @Test
  fun aCardWithoutSourcesAndNoCardsShowNone() {
    assertEquals(emptyList<ShownSource>(), kb.sourcesOf(listOf(WATER), "cs"))
    assertEquals(emptyList<ShownSource>(), kb.sourcesOf(emptyList(), "cs"))
  }

  @Test
  fun theAssistantNeverGetsTheSources() {
    val czech = AnswerSettings(citizenLanguage = "cs")
    val llm = FakeLlm(reply = listOf("Vypni spotřebiče."))
    runSuspend { cardSearchAssistant(kb, llm).answer("Nejde elektřina", emptyList(), czech) }
    val skillLlm = FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Ok."))
    runSuspend { SkillAssistant(kb, skillLlm).answer("Nejde elektřina", emptyList(), czech) }

    val prompts =
      listOf(llm.prompts.single().systemInstruction, skillLlm.prompts.single().systemInstruction) +
        knowledgeCardSkills(kb, "cs").flatMap { listOf(it.description, it.instructions) }
    for (text in prompts) {
      for (leak in listOf("Příručka", "hzscr", "Leták")) assertFalse(text, leak in text)
    }
  }
}
