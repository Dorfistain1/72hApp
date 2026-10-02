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
 * Instructions. With no relevant card the answer is a Guess.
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
    val prompt =
      LlmPrompt(
        systemInstruction = systemInstruction(cards, settings.citizenLanguage),
        history = conversation.takeLast(maxHistoryTurns),
        message = question,
      )
    val text = llm.generate(prompt, onText)
    return Answer(
      text = text,
      sourceCards = cards,
      images = cards.flatMap { knowledgeBase.imagesOf(it) }.distinctBy { it.id },
      isGuess = cards.isEmpty(),
    )
  }

  private fun systemInstruction(cards: List<KnowledgeCard>, language: Language): String =
    buildString {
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
      append("Answer in ").append(languageName(language)).append('.')
    }
}

/** The English name of [language], for telling the model which language to answer in. */
internal fun languageName(language: Language): String =
  Locale.forLanguageTag(language).getDisplayLanguage(Locale.ENGLISH).ifEmpty { language }
