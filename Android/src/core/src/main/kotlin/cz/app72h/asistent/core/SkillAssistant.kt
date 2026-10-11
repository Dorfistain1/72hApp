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
 * The Skill answer engine, for Gemma-4 with function calling: every Knowledge Card is offered as a
 * Skill (see [knowledgeCardSkills]), the prompt lists their names and descriptions, and the model
 * loads the ones the question needs. The cards of the loaded Skills are the answer's sources; an
 * answer for which no Skill was loaded is a Guess.
 *
 * With Guesses off, nothing the model says is shown until it has loaded a Skill, and an answer
 * without one is replaced by the [NO_INFORMATION_TEXT_KEY] App Text.
 */
class SkillAssistant(
  private val knowledgeBase: KnowledgeBase,
  private val llm: LlmRuntime,
  private val maxHistoryTurns: Int = 6,
) : Assistant {
  override suspend fun answer(
    question: String,
    conversation: List<Turn>,
    settings: AnswerSettings,
    onText: (String) -> Unit,
  ): Answer {
    val noInformation =
      knowledgeBase.appText(NO_INFORMATION_TEXT_KEY, settings.citizenLanguage)?.value
        ?: DEFAULT_NO_INFORMATION_TEXT
    val skills =
      knowledgeCardSkills(
        knowledgeBase,
        settings.citizenLanguage,
        settings.citizenProfile.promptNeedIds,
      )
    if (skills.isEmpty() && !settings.allowGuesses) return noInformation(noInformation, onText)
    // A short follow-up ("A co dál?") the model answers from the conversation, without loading a
    // Skill again, is backed by the cards of the previous answer.
    val followUpCards =
      if (words(question) <= FOLLOW_UP_MAX_WORDS) previousAnswerCards(knowledgeBase, conversation)
      else emptyList()
    // The runtime may report a loaded Skill from another thread.
    val loaded = mutableListOf<KnowledgeCard>()
    fun hasSources() = followUpCards.isNotEmpty() || synchronized(loaded) { loaded.isNotEmpty() }
    // With Guesses off, text is held until a Skill is loaded. Held text is shown once one is: the
    // runtime may deliver text the model wrote before the call only after reporting the call.
    val held = StringBuilder()
    val text = StringBuilder()
    fun show(piece: String) {
      text.append(piece)
      onText(piece)
    }
    val prompt =
      LlmPrompt(
        systemInstruction = systemInstruction(skills, noInformation, settings),
        history = conversation.takeLast(maxHistoryTurns),
        message = question,
        maxOutputTokens = if (settings.shortenAnswers) SHORT_ANSWER_MAX_TOKENS else null,
        skills = skills,
      )
    llm.generate(
      prompt,
      onSkillLoaded = { skill ->
        val card = knowledgeBase.cards.firstOrNull { it.id == skill.name }
        if (card != null) synchronized(loaded) { if (card !in loaded) loaded += card }
      },
      onText = { piece ->
        if (settings.allowGuesses || hasSources()) {
          if (held.isNotEmpty()) show(held.toString()).also { held.clear() }
          show(piece)
        } else {
          held.append(piece)
        }
      },
    )
    val cards = synchronized(loaded) { loaded.toList() }.ifEmpty { followUpCards }
    if (cards.isEmpty() && !settings.allowGuesses) return noInformation(noInformation, onText)
    if (held.isNotEmpty()) show(held.toString())
    if (cards.isNotEmpty() && sameSentence(text.toString(), noInformation)) {
      // The model loaded a Skill and found that it does not cover the question.
      return Answer(text.toString(), emptyList(), emptyList(), isGuess = false)
    }
    return Answer(
      text = text.toString(),
      sourceCards = cards,
      images = cards.flatMap { knowledgeBase.imagesOf(it) }.distinctBy { it.id },
      isGuess = cards.isEmpty(),
    )
  }

  private fun noInformation(text: String, onText: (String) -> Unit): Answer {
    onText(text)
    return Answer(text, sourceCards = emptyList(), images = emptyList(), isGuess = false)
  }

  private fun systemInstruction(
    skills: List<Skill>,
    noInformation: String,
    settings: AnswerSettings,
  ): String =
    buildString {
      val language = settings.citizenLanguage
      knowledgeBase.assistantInstructions(language)?.let { append(it.value).append("\n\n") }
      // Without cards there is no load_skill tool to mention; only Guesses get this far.
      if (skills.isNotEmpty()) appendSkills(skills, noInformation, settings)
      else append(GUESS_INSTRUCTION).append("\n\n")
      if (settings.shortenAnswers) append(SHORT_ANSWER_INSTRUCTION).append("\n\n")
      // A Guess has no card steps to choose from.
      if (skills.isNotEmpty()) {
        val mostImportant =
          knowledgeBase.appText(MOST_IMPORTANT_TEXT_KEY, language)?.value
            ?: DEFAULT_MOST_IMPORTANT_TEXT
        appendCitizenProfile(settings, mostImportant)
      }
      // Last, because models follow the last instruction best.
      append("Answer in ").append(languageName(language)).append('.')
    }

  private fun StringBuilder.appendSkills(
    skills: List<Skill>,
    noInformation: String,
    settings: AnswerSettings,
  ) {
    append(
      "You have these skills, each with official crisis guidance on one topic. Before you " +
        "answer, call the $LOAD_SKILL_TOOL_NAME tool with the name of the skill that covers " +
        "the question, also for a follow-up question, and answer only from the instructions " +
        "it returns. Do not mention skills or tools in the answer.\n\n"
    )
    for (skill in skills) {
      append("- Skill name: \"").append(skill.name).append("\"\n")
      append("  Description: ").append(skill.description).append('\n')
    }
    append('\n')
    if (settings.allowGuesses) {
      append("If no skill covers the question, do not load one. ").append(GUESS_INSTRUCTION)
    } else {
      append("If no skill covers the question, do not load one and reply only with: ")
        .append(noInformation)
    }
    append("\n\n")
  }
}

private const val GUESS_INSTRUCTION =
  "Answer from your general knowledge in two or three short, practical sentences. " +
    "If you are not sure, say that you do not know."

/**
 * Every Knowledge Card of [knowledgeBase] as a Skill named by the card's id, in [citizenLanguage]
 * or, for a card not translated into it, the language [KnowledgeBase.cardVersion] falls back to.
 * The description (title and keywords) is what the model chooses by; the instructions hold the
 * card's title, body, its texts for the confirmed [needIds] and the descriptions of the images the
 * app shows with the answer.
 */
fun knowledgeCardSkills(
  knowledgeBase: KnowledgeBase,
  citizenLanguage: Language,
  needIds: Set<String> = emptySet(),
): List<Skill> =
  knowledgeBase.cards.map { card ->
    val localized = knowledgeBase.cardVersion(card, citizenLanguage)
    val version = localized.value
    val description =
      if (version.keywords.isEmpty()) version.title
      else "${version.title} (${version.keywords.joinToString(", ")})"
    val instructions = buildString {
      append("# ").append(version.title).append("\n\n").append(version.body.trim())
      appendNeedTexts(knowledgeBase.needTexts(localized, needIds))
      val images =
        knowledgeBase.imagesOf(card).mapNotNull {
          knowledgeBase.resolve(it.descriptions, citizenLanguage)?.value
        }
      if (images.isNotEmpty()) {
        append("\n\nThe app shows these images with the answer: ")
        append(images.joinToString("; "))
      }
    }
    Skill(name = card.id, description = description, instructions = instructions)
  }
