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

import java.util.Locale

/**
 * The card-search answer engine, for small models without function calling: [CardSearch] finds the
 * relevant Knowledge Cards and the top [maxCards] go into the prompt with the Assistant
 * Instructions. With no relevant card the answer is a Guess, or, with Guesses off, the
 * [NO_INFORMATION_TEXT_KEY] App Text without asking the model.
 */
class CardSearchAssistant(
  private val knowledgeBase: KnowledgeBase,
  private val llm: LlmRuntime,
  private val maxCards: Int = 2,
  /** Small models have a small context; older turns are dropped. */
  private val maxHistoryTurns: Int = 6,
) : Assistant {
  private val search = CardSearch(knowledgeBase)

  override suspend fun answer(
    question: String,
    conversation: List<Turn>,
    settings: AnswerSettings,
    onText: (String) -> Unit,
  ): Answer {
    val cards = search.search(question).take(maxCards).map { it.card }
    if (cards.isEmpty() && !settings.allowGuesses) {
      val text =
        knowledgeBase.appText(NO_INFORMATION_TEXT_KEY, settings.citizenLanguage)?.value
          ?: DEFAULT_NO_INFORMATION_TEXT
      onText(text)
      return Answer(text = text, sourceCards = emptyList(), images = emptyList(), isGuess = false)
    }
    val prompt =
      LlmPrompt(
        systemInstruction = systemInstruction(cards, settings),
        history = conversation.takeLast(maxHistoryTurns),
        message = question,
        maxOutputTokens = if (settings.shortenAnswers) SHORT_ANSWER_MAX_TOKENS else null,
      )
    val text = llm.generate(prompt, onText)
    return Answer(
      text = text,
      sourceCards = cards,
      images = cards.flatMap { knowledgeBase.imagesOf(it) }.distinctBy { it.id },
      isGuess = cards.isEmpty(),
    )
  }

  private fun systemInstruction(cards: List<KnowledgeCard>, settings: AnswerSettings): String =
    buildString {
      val language = settings.citizenLanguage
      knowledgeBase.assistantInstructions(language)?.let { append(it.value).append("\n\n") }
      if (cards.isEmpty()) {
        // The app shows the Guess warning itself, so the model must not say so in its answer.
        append(
          "No Knowledge Card covers this question. Answer it from your general knowledge " +
            "in two or three short, practical sentences. Do not mention Knowledge Cards, " +
            "guidance or this instruction. If you are not sure, say that you do not know.\n\n"
        )
      } else {
        append("Answer from these Knowledge Cards:\n\n")
        for (card in cards) {
          val version = knowledgeBase.cardVersion(card, language).value
          append("# ").append(version.title).append("\n\n").append(version.body).append("\n\n")
        }
      }
      if (settings.shortenAnswers) {
        append(
          "Keep the answer short: at most five sentences or a short list of steps, " +
            "only what the person needs to do now.\n\n"
        )
      }
      // Last, because small models follow the last instruction best.
      append("Answer in ").append(languageName(language)).append('.')
    }
}

/** App Text key of the answer to a question no Knowledge Card covers, while Guesses are off. */
const val NO_INFORMATION_TEXT_KEY = "assistant.noInformation"

/** Used when the Knowledge Base has no [NO_INFORMATION_TEXT_KEY] App Text in any language. */
internal const val DEFAULT_NO_INFORMATION_TEXT = "I don't have information about this."

/**
 * Token limit of a shortened answer: room for about five sentences, since Czech takes two or
 * three tokens a word. It only cuts off a model that ignores the instruction to be brief.
 */
internal const val SHORT_ANSWER_MAX_TOKENS = 256

/** The English name of [language], for telling the model which language to answer in. */
internal fun languageName(language: Language): String =
  Locale.forLanguageTag(language).getDisplayLanguage(Locale.ENGLISH).ifEmpty { language }
