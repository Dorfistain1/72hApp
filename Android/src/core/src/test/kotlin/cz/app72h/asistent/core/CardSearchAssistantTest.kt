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

import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.startCoroutine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The card-search answer engine, with a fake LLM in place of the on-device model. */
class CardSearchAssistantTest {
  private val llm = FakeLlm(reply = listOf("Vypni ", "spotřebiče."))
  private val assistant = CardSearchAssistant(testKnowledgeBase(), llm)
  private val czech = AnswerSettings(citizenLanguage = "cs")

  private fun ask(
    question: String,
    conversation: List<Turn> = emptyList(),
    settings: AnswerSettings = czech,
  ) =
    runSuspend { assistant.answer(question, conversation, settings) }

  @Test
  fun answersFromTheCardTheQuestionFinds() {
    val answer = ask("Nejde elektřina")

    assertEquals("Vypni spotřebiče.", answer.text)
    assertEquals(listOf("blackout"), answer.sourceCards.map { it.id })
    assertFalse(answer.isGuess)
  }

  @Test
  fun showsExactlyTheImagesOfTheSourceCards() {
    assertEquals(listOf("recovery-position", "cpr"), ask("Soused omdlel").images.map { it.id })
    assertEquals(emptyList<String>(), ask("Nejde elektřina").images.map { it.id })
  }

  @Test
  fun putsTheInstructionsAndTheFoundCardIntoThePrompt() {
    ask("Nejde elektřina")

    val system = llm.prompts.single().systemInstruction
    assertTrue(system, "Jsi krizový asistent." in system)
    assertTrue(system, "Výpadek proudu" in system)
    assertTrue(system, "Vypni spotřebiče. Nech zapnuté jedno světlo." in system)
    assertFalse(system, "Pitná voda" in system)
    assertEquals("Nejde elektřina", llm.prompts.single().message)
  }

  @Test
  fun usesTheCardVersionAndInstructionsInTheCitizensLanguage() {
    ask("power cut", settings = AnswerSettings(citizenLanguage = "en"))

    val system = llm.prompts.single().systemInstruction
    assertTrue(system, "You are a crisis assistant." in system)
    assertTrue(system, "Switch off appliances." in system)
    assertFalse(system, "Vypni spotřebiče." in system)
  }

  @Test
  fun asksForAnAnswerInTheCitizensLanguage() {
    ask("Nejde elektřina")
    assertTrue("Answer in Czech." in llm.prompts.last().systemInstruction)

    ask("power cut", settings = AnswerSettings(citizenLanguage = "en"))
    assertTrue("Answer in English." in llm.prompts.last().systemInstruction)
  }

  @Test
  fun aCardMissingInTheCitizensLanguageIsStillUsedButTheAnswerIsInTheirLanguage() {
    // The emergency kit exists in Czech only; "powerbank" is in its body.
    val answer = ask("Do I need a powerbank?", settings = AnswerSettings("en"))

    assertEquals(listOf("emergency-kit"), answer.sourceCards.map { it.id })
    val system = llm.prompts.single().systemInstruction
    assertTrue(system, "Evakuační zavazadlo" in system)
    assertTrue(system, "Answer in English." in system)
  }

  @Test
  fun anAnswerWithNoRelevantCardIsAGuess() {
    val answer = ask("Jak upéct chleba?")

    assertTrue(answer.isGuess)
    assertEquals("Vypni spotřebiče.", answer.text)
    assertEquals(emptyList<KnowledgeCard>(), answer.sourceCards)
    assertEquals(emptyList<CardImage>(), answer.images)
  }

  @Test
  fun aGuessPromptHoldsNoCards() {
    ask("Jak upéct chleba?")

    val system = llm.prompts.single().systemInstruction
    assertTrue(system, "Jsi krizový asistent." in system)
    for (card in TEST_CARDS) {
      for (version in card.versions.values) assertFalse(system, version.title in system)
    }
  }

  @Test
  fun aGuessPromptAsksForAShortGeneralAnswerWithoutTalkingAboutCards() {
    // Small models otherwise just repeat "no Knowledge Card covers this" back to the Citizen.
    ask("Jak upéct chleba?")

    val system = llm.prompts.single().systemInstruction
    assertTrue(system, "general knowledge" in system)
    assertTrue(system, "Do not mention" in system)
    assertTrue(system, "say that you do not know" in system)
  }

  @Test
  fun anOffTopicQuestionAfterAnAnsweredOneIsStillAGuess() {
    // The earlier conversation never lends its cards to a new question.
    val conversation =
      listOf(
        Turn(Speaker.CITIZEN, "Nejde elektřina"),
        Turn(Speaker.ASSISTANT, "Vypni spotřebiče."),
      )

    val answer = ask("Jak upéct chleba?", conversation)

    assertTrue(answer.isGuess)
    assertEquals(emptyList<KnowledgeCard>(), answer.sourceCards)
  }

  @Test
  fun theConversationSoFarIsPassedToTheModel() {
    val conversation =
      listOf(Turn(Speaker.CITIZEN, "Soused omdlel"), Turn(Speaker.ASSISTANT, "Zavolej 155."))

    ask("Nejde elektřina", conversation)

    assertEquals(conversation, llm.prompts.single().history)
  }

  @Test
  fun onlyTheLatestTurnsArePassedToTheModel() {
    val conversation =
      (1..20).map { Turn(if (it % 2 == 1) Speaker.CITIZEN else Speaker.ASSISTANT, "turn $it") }

    ask("Nejde elektřina", conversation)

    assertEquals(conversation.takeLast(6), llm.prompts.single().history)
  }

  @Test
  fun streamsTheAnswerTextAsItIsGenerated() {
    val streamed = mutableListOf<String>()

    runSuspend {
      assistant.answer("Nejde elektřina", emptyList(), czech, onText = { streamed += it })
    }

    assertEquals(listOf("Vypni ", "spotřebiče."), streamed)
  }
}

/** Replies with [reply], piece by piece, and records every prompt it gets. */
class FakeLlm(private val reply: List<String>) : LlmRuntime {
  val prompts = mutableListOf<LlmPrompt>()

  override suspend fun generate(prompt: LlmPrompt, onText: (String) -> Unit): String {
    prompts += prompt
    reply.forEach(onText)
    return reply.joinToString("")
  }
}

/** Runs [block] to completion; enough for code that never really suspends, like [FakeLlm]. */
fun <T> runSuspend(block: suspend () -> T): T {
  var result: Result<T>? = null
  block.startCoroutine(Continuation(EmptyCoroutineContext) { result = it })
  return checkNotNull(result) { "block suspended" }.getOrThrow()
}
