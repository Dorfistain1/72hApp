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

/** The Skill answer engine, with a fake LLM that loads Skills the way Gemma-4 calls functions. */
class SkillAssistantTest {
  private val czech = AnswerSettings(citizenLanguage = "cs")
  private val czechWithGuesses = AnswerSettings(citizenLanguage = "cs", allowGuesses = true)

  private fun ask(
    llm: FakeSkillLlm,
    question: String = "Nejde elektřina",
    conversation: List<Turn> = emptyList(),
    settings: AnswerSettings = czech,
    streamed: MutableList<String> = mutableListOf(),
  ): Answer =
    runSuspend {
      SkillAssistant(testKnowledgeBase(), llm).answer(question, conversation, settings) {
        streamed += it
      }
    }

  @Test
  fun everyKnowledgeCardBecomesASkillNamedByItsId() {
    val skills = knowledgeCardSkills(testKnowledgeBase(), "cs")

    assertEquals(listOf("blackout", "water", "first-aid", "emergency-kit"), skills.map { it.name })
  }

  @Test
  fun aSkillDescribesItsCardByTitleAndKeywordsAndHoldsTheBody() {
    val blackout = knowledgeCardSkills(testKnowledgeBase(), "cs").first { it.name == "blackout" }

    assertTrue(blackout.description, "Výpadek proudu" in blackout.description)
    assertTrue(blackout.description, "nejde elektřina" in blackout.description)
    assertFalse(blackout.description, "Ledničku neotvírej." in blackout.description)
    assertTrue(blackout.instructions, "Výpadek proudu" in blackout.instructions)
    assertTrue(blackout.instructions, "Ledničku neotvírej." in blackout.instructions)
  }

  @Test
  fun skillsAreInTheCitizensLanguageWithFallbackForMissingTranslations() {
    val skills = knowledgeCardSkills(testKnowledgeBase(), "en")

    assertTrue("Keep the fridge closed." in skills.first { it.name == "blackout" }.instructions)
    // The emergency kit exists in Czech only.
    assertTrue("Sbal doklady" in skills.first { it.name == "emergency-kit" }.instructions)
  }

  @Test
  fun aSkillTellsTheModelWhichImagesTheCitizenSees() {
    val firstAid = knowledgeCardSkills(testKnowledgeBase(), "en").first { it.name == "first-aid" }

    assertTrue(firstAid.instructions, "Recovery position" in firstAid.instructions)
    assertTrue(firstAid.instructions, "CPR" in firstAid.instructions)
  }

  @Test
  fun answersFromTheLoadedSkillsCard() {
    val llm = FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Vypni ", "spotřebiče."))
    val streamed = mutableListOf<String>()

    val answer = ask(llm, streamed = streamed)

    assertEquals("Vypni spotřebiče.", answer.text)
    assertEquals(listOf("Vypni ", "spotřebiče."), streamed)
    assertEquals(listOf("blackout"), answer.sourceCards.map { it.id })
    assertFalse(answer.isGuess)
  }

  @Test
  fun showsExactlyTheImagesOfTheLoadedSkillsCards() {
    val withImages = ask(FakeSkillLlm(loads = listOf("first-aid"), reply = listOf("Zavolej 155.")))
    val withoutImages = ask(FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Vypni.")))

    assertEquals(listOf("recovery-position", "cpr"), withImages.images.map { it.id })
    assertEquals(emptyList<String>(), withoutImages.images.map { it.id })
  }

  @Test
  fun everyLoadedSkillIsASourceOnceInLoadOrder() {
    val llm = FakeSkillLlm(loads = listOf("water", "blackout", "water"), reply = listOf("Ok."))

    assertEquals(listOf("water", "blackout"), ask(llm).sourceCards.map { it.id })
  }

  @Test
  fun anAnswerWithNoSkillLoadedIsAGuess() {
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Upeč ", "ho."))

    val answer = ask(llm, question = "Jak upéct chleba?", settings = czechWithGuesses)

    assertTrue(answer.isGuess)
    assertEquals("Upeč ho.", answer.text)
    assertEquals(emptyList<KnowledgeCard>(), answer.sourceCards)
    assertEquals(emptyList<CardImage>(), answer.images)
  }

  @Test
  fun anUnknownSkillNameLoadsNothingSoTheAnswerIsAGuess() {
    val llm = FakeSkillLlm(loads = listOf("bread"), reply = listOf("Upeč ho."))

    val answer = ask(llm, question = "Jak upéct chleba?", settings = czechWithGuesses)

    assertTrue(answer.isGuess)
    assertEquals(emptyList<KnowledgeCard>(), answer.sourceCards)
  }

  @Test
  fun withGuessesOffAGuessIsReplacedByTheNoInformationTextAndNeverShown() {
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Upeč ", "ho."))
    val streamed = mutableListOf<String>()

    val answer = ask(llm, question = "Jak upéct chleba?", streamed = streamed)

    assertEquals("K tomu nemám informace.", answer.text)
    assertEquals(listOf("K tomu nemám informace."), streamed)
    assertFalse(answer.isGuess)
    assertEquals(emptyList<KnowledgeCard>(), answer.sourceCards)
  }

  @Test
  fun withGuessesOffTextIsHeldUntilASkillIsLoaded() {
    val llm =
      FakeSkillLlm(before = listOf("Hledám… "), loads = listOf("blackout"), reply = listOf("Vypni."))
    val streamed = mutableListOf<String>()
    var shownBeforeLoad = -1
    llm.beforeLoad = { shownBeforeLoad = streamed.size }

    val answer = ask(llm, streamed = streamed)

    assertEquals(0, shownBeforeLoad)
    assertEquals("Hledám… Vypni.", answer.text)
    assertEquals("Hledám… Vypni.", streamed.joinToString(""))
  }

  @Test
  fun aShortFollowUpAnsweredWithoutLoadingASkillKeepsThePreviousCards() {
    val conversation =
      listOf(
        Turn(Speaker.CITIZEN, "Nejde elektřina"),
        Turn(Speaker.ASSISTANT, "Vypni spotřebiče.", sourceCardIds = listOf("blackout")),
      )
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Ledničku neotvírej."))

    val answer = ask(llm, question = "A co dál?", conversation = conversation)

    assertEquals("Ledničku neotvírej.", answer.text)
    assertEquals(listOf("blackout"), answer.sourceCards.map { it.id })
    assertFalse(answer.isGuess)
  }

  @Test
  fun aLongerQuestionAfterAnAnswerStillNeedsASkill() {
    val conversation =
      listOf(
        Turn(Speaker.CITIZEN, "Nejde elektřina"),
        Turn(Speaker.ASSISTANT, "Vypni spotřebiče.", sourceCardIds = listOf("blackout")),
      )
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Upeč ho."))

    val answer = ask(llm, question = "Jak upéct chleba?", conversation = conversation)

    assertEquals("K tomu nemám informace.", answer.text)
  }

  @Test
  fun withoutCardsAndWithGuessesOffTheModelIsNotAsked() {
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Upeč ho."))

    val answer =
      runSuspend {
        SkillAssistant(testKnowledgeBase(cards = emptyList()), llm)
          .answer("Jak upéct chleba?", emptyList(), czech)
      }

    assertEquals("K tomu nemám informace.", answer.text)
    assertEquals(emptyList<LlmPrompt>(), llm.prompts)
  }

  @Test
  fun withoutCardsAGuessPromptDoesNotMentionTheSkillTool() {
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Upeč ho."))

    val answer =
      runSuspend {
        SkillAssistant(testKnowledgeBase(cards = emptyList()), llm)
          .answer("Jak upéct chleba?", emptyList(), czechWithGuesses)
      }

    assertTrue(answer.isGuess)
    assertFalse(LOAD_SKILL_TOOL_NAME in llm.prompts.single().systemInstruction)
  }

  @Test
  fun aModelThatLoadedASkillButSaysItHasNoInformationGivesNoSources() {
    val llm = FakeSkillLlm(loads = listOf("water"), reply = listOf("K tomu nemám informace."))

    val answer = ask(llm, question = "Jak dlouho vydrží konzerva?")

    assertEquals("K tomu nemám informace.", answer.text)
    assertEquals(emptyList<KnowledgeCard>(), answer.sourceCards)
    assertFalse(answer.isGuess)
  }

  @Test
  fun offersEveryCardAsASkillInTheCitizensLanguage() {
    val llm = FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Ok."))

    ask(llm, settings = AnswerSettings(citizenLanguage = "en"))

    assertEquals(knowledgeCardSkills(testKnowledgeBase(), "en"), llm.prompts.single().skills)
  }

  @Test
  fun thePromptListsTheSkillsButNotTheirBodies() {
    val llm = FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Ok."))

    ask(llm)

    val system = llm.prompts.single().systemInstruction
    assertTrue(system, "Jsi krizový asistent." in system)
    assertTrue(system, LOAD_SKILL_TOOL_NAME in system)
    for (skill in knowledgeCardSkills(testKnowledgeBase(), "cs")) {
      assertTrue(system, skill.name in system)
      assertTrue(system, skill.description in system)
    }
    assertFalse(system, "Ledničku neotvírej." in system)
    assertTrue(system, system.endsWith("Answer in Czech."))
    assertEquals("Nejde elektřina", llm.prompts.single().message)
  }

  @Test
  fun withGuessesOffThePromptGivesTheNoInformationReply() {
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Ok."))

    ask(llm)

    assertTrue("K tomu nemám informace." in llm.prompts.single().systemInstruction)
  }

  @Test
  fun withGuessesOnThePromptAllowsAGeneralAnswer() {
    val llm = FakeSkillLlm(loads = emptyList(), reply = listOf("Ok."))

    ask(llm, settings = czechWithGuesses)

    val system = llm.prompts.single().systemInstruction
    assertTrue(system, "general knowledge" in system)
    assertFalse(system, "K tomu nemám informace." in system)
  }

  @Test
  fun shortensAnswersByInstructionAndTokenLimitOnlyWhenAsked() {
    val shortLlm = FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Ok."))
    val longLlm = FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Ok."))

    ask(shortLlm)
    ask(longLlm, settings = czech.copy(shortenAnswers = false))

    assertEquals(SHORT_ANSWER_MAX_TOKENS, shortLlm.prompts.single().maxOutputTokens)
    assertTrue("Keep the answer short" in shortLlm.prompts.single().systemInstruction)
    assertNull(longLlm.prompts.single().maxOutputTokens)
    assertFalse("Keep the answer short" in longLlm.prompts.single().systemInstruction)
  }

  @Test
  fun passesTheRecentConversation() {
    val conversation =
      (1..10).map { Turn(if (it % 2 == 1) Speaker.CITIZEN else Speaker.ASSISTANT, "turn $it") }
    val llm = FakeSkillLlm(loads = listOf("blackout"), reply = listOf("Ok."))

    ask(llm, question = "A co dál?", conversation = conversation)

    assertEquals(conversation.takeLast(6), llm.prompts.single().history)
  }
}

/**
 * Stands in for Gemma-4 with function calling: streams [before], loads the Skills named in
 * [loads] (a name the prompt does not offer loads nothing, as the real runtime answers "Skill not
 * found"), then streams [reply]. Records every prompt it gets.
 */
class FakeSkillLlm(
  private val loads: List<String>,
  private val reply: List<String>,
  private val before: List<String> = emptyList(),
) : LlmRuntime {
  val prompts = mutableListOf<LlmPrompt>()
  /** Runs just before each Skill is loaded. */
  var beforeLoad: () -> Unit = {}

  override suspend fun generate(
    prompt: LlmPrompt,
    onSkillLoaded: (Skill) -> Unit,
    onText: (String) -> Unit,
  ): String {
    prompts += prompt
    before.forEach(onText)
    for (name in loads) {
      prompt.skills.firstOrNull { it.name == name }?.let {
        beforeLoad()
        onSkillLoaded(it)
      }
    }
    reply.forEach(onText)
    return (before + reply).joinToString("")
  }
}
