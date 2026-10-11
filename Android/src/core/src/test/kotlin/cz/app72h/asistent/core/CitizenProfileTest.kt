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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Citizen Profile ("About Me") and how both answer engines put it into the prompt. */
class CitizenProfileTest {
  private val teacher = "Jsem učitelka v mateřské škole."
  private val on = CitizenProfile(text = teacher, enabled = true)

  private fun cardSearchPrompt(
    profile: CitizenProfile,
    knowledgeBase: KnowledgeBase = testKnowledgeBase(),
    allowGuesses: Boolean = false,
  ): LlmPrompt {
    val llm = FakeLlm(reply = listOf("Vypni spotřebiče."))
    val settings = AnswerSettings("cs", allowGuesses = allowGuesses, citizenProfile = profile)
    runSuspend {
      cardSearchAssistant(knowledgeBase, llm).answer("Nejde elektřina", emptyList(), settings)
    }
    return llm.prompts.single()
  }

  private fun skillPrompt(
    profile: CitizenProfile,
    knowledgeBase: KnowledgeBase = testKnowledgeBase(),
    allowGuesses: Boolean = false,
  ): LlmPrompt {
    val loads = if (knowledgeBase.cards.isEmpty()) emptyList() else listOf("blackout")
    val llm = FakeSkillLlm(loads = loads, reply = listOf("Vypni spotřebiče."))
    val settings = AnswerSettings("cs", allowGuesses = allowGuesses, citizenProfile = profile)
    runSuspend {
      SkillAssistant(knowledgeBase, llm).answer("Nejde elektřina", emptyList(), settings)
    }
    return llm.prompts.single()
  }

  private fun bothPrompts(
    profile: CitizenProfile,
    knowledgeBase: KnowledgeBase = testKnowledgeBase(),
    allowGuesses: Boolean = false,
  ) =
    listOf(
        cardSearchPrompt(profile, knowledgeBase, allowGuesses),
        skillPrompt(profile, knowledgeBase, allowGuesses),
      )
      .map { it.systemInstruction }

  @Test
  fun whenOnTheProfileComesLastBeforeTheAnswerLanguageInBothEngines() {
    for (system in bothPrompts(on)) {
      val framed = "The person asking wrote about themselves: \"$teacher\""
      assertTrue(system, framed in system)
      assertTrue(system, system.indexOf("Jsi krizový asistent.") < system.indexOf(framed))
      assertTrue(system, system.indexOf(framed) < system.indexOf("Answer in Czech."))
    }
  }

  @Test
  fun theCardStepsStayAsWrittenAndOneLineSaysWhichMattersMost() {
    for (system in bothPrompts(on)) {
      assertTrue(system, "Give the card steps as written." in system)
      assertTrue(system, "add one last line: \"Pro vás je nejdůležitější:\"" in system)
      assertTrue(system, "copied word for word" in system)
    }
  }

  @Test
  fun withoutTheMostImportantAppTextTheLineStartsInEnglish() {
    val base = testKnowledgeBase()
    val withoutIt = base.copy(appTexts = base.appTexts - MOST_IMPORTANT_TEXT_KEY)

    for (system in bothPrompts(on, withoutIt)) {
      assertTrue(system, "\"$DEFAULT_MOST_IMPORTANT_TEXT\"" in system)
    }
  }

  @Test
  fun aGuessGetsNoProfile() {
    // A Guess has no card steps to choose from.
    val noCards = testKnowledgeBase(cards = emptyList())

    assertEquals(
      bothPrompts(CitizenProfile(), noCards, allowGuesses = true),
      bothPrompts(on, noCards, allowGuesses = true),
    )
  }

  @Test
  fun whenOffOrEmptyNothingAboutTheProfileIsInThePrompt() {
    val withoutProfile = bothPrompts(CitizenProfile())
    for (profile in
      listOf(on.copy(enabled = false), CitizenProfile("", true), CitizenProfile("  \n ", true))) {
      assertEquals(withoutProfile, bothPrompts(profile))
    }
    for (system in withoutProfile) assertFalse(system, "themselves" in system)
  }

  @Test
  fun cardRetrievalSearchesTheQuestionOnly() {
    val embedder = FakeEmbedder()
    val knowledgeBase = testKnowledgeBase()
    val search =
      runSuspend { CardSearch.prepare(knowledgeBase, embedder, InMemoryEmbeddingStore()) }
    embedder.embedded.clear()
    val llm = FakeLlm(reply = listOf("Vypni spotřebiče."))
    // The profile mentions water; the question is about the blackout.
    val profile = CitizenProfile("Starám se o studnu s pitnou vodou.", enabled = true)

    val answer = runSuspend {
      CardSearchAssistant(knowledgeBase, llm, search)
        .answer("Nejde elektřina", emptyList(), AnswerSettings("cs", citizenProfile = profile))
    }

    assertEquals(listOf("Nejde elektřina"), embedder.embedded)
    assertEquals(listOf("blackout"), answer.sourceCards.map { it.id })
    assertEquals("Nejde elektřina", llm.prompts.single().message)
  }

  @Test
  fun anEditIsCutToTheCap() {
    val edited = CitizenProfile().edited("a".repeat(CITIZEN_PROFILE_MAX_LENGTH + 20))

    assertEquals(CITIZEN_PROFILE_MAX_LENGTH, edited.text.length)
  }

  @Test
  fun theCapNeverSplitsACharacter() {
    // An emoji is two chars; one cut in half would leave a broken character.
    val edited = CitizenProfile().edited("a".repeat(CITIZEN_PROFILE_MAX_LENGTH - 1) + "😀")

    assertEquals("a".repeat(CITIZEN_PROFILE_MAX_LENGTH - 1), edited.text)
  }

  @Test
  fun thePromptGetsAtMostTheCapEvenFromALongerStoredText() {
    val stored = CitizenProfile(text = "b".repeat(CITIZEN_PROFILE_MAX_LENGTH + 100), enabled = true)

    assertEquals("b".repeat(CITIZEN_PROFILE_MAX_LENGTH), stored.promptText)
    for (system in bothPrompts(stored)) {
      assertFalse(system, "b".repeat(CITIZEN_PROFILE_MAX_LENGTH + 1) in system)
    }
  }

  @Test
  fun fillingAnEmptyBoxSwitchesTheProfileOn() {
    assertTrue(CitizenProfile().edited(teacher).enabled)
  }

  @Test
  fun editingAProfileSwitchedOffKeepsItOff() {
    val off = CitizenProfile(text = teacher, enabled = false)

    assertFalse(off.edited("$teacher Mám astma.").enabled)
  }

  @Test
  fun anEmptyOrOffProfileHasNoPromptText() {
    assertNull(CitizenProfile().promptText)
    assertNull(CitizenProfile("   ", enabled = true).promptText)
    assertNull(on.copy(enabled = false).promptText)
    assertEquals(teacher, CitizenProfile("  $teacher\n", enabled = true).promptText)
  }
}
