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
 * The card-search answer engine, for small models without function calling: [search] finds the
 * relevant Knowledge Cards and the top [maxCards] go into the prompt with the Assistant
 * Instructions. With no relevant card the answer is a Guess, or, with Guesses off, the
 * [NO_INFORMATION_TEXT_KEY] App Text without asking the model.
 *
 * [search] is null while the card embeddings are still being computed; every answer is then the
 * [PREPARING_GUIDES_TEXT_KEY] App Text, never an answer without the cards.
 *
 * A question no card covers may continue the previous answer ("A co dál?"), so the cards that
 * answer came from carry over: a short follow-up is answered from them as usual. Any longer
 * question, with Guesses off, gets them too, but the model is told to reply with the
 * no-information text when they do not answer it.
 */
class CardSearchAssistant(
  private val knowledgeBase: KnowledgeBase,
  private val llm: LlmRuntime,
  private val search: CardSearch?,
  private val maxCards: Int = 2,
  /** Small models have a small context; older turns are dropped. */
  private val maxHistoryTurns: Int = 6,
) : Assistant {
  override suspend fun answer(
    question: String,
    conversation: List<Turn>,
    settings: AnswerSettings,
    onText: (String) -> Unit,
  ): Answer {
    if (search == null) {
      val preparing =
        appText(PREPARING_GUIDES_TEXT_KEY, settings, DEFAULT_PREPARING_GUIDES_TEXT)
      onText(preparing)
      return Answer(text = preparing, sourceCards = emptyList(), images = emptyList(), isGuess = false)
    }
    val found = search.search(question).take(maxCards).map { it.card }
    val previous = previousAnswerCards(knowledgeBase, conversation)
    val noInformation = appText(NO_INFORMATION_TEXT_KEY, settings, DEFAULT_NO_INFORMATION_TEXT)
    // Set when the cards are only the previous answer's and may not cover the question.
    var guard: String? = null
    val cards =
      when {
        found.isNotEmpty() -> found
        previous.isEmpty() -> emptyList()
        words(question) <= FOLLOW_UP_MAX_WORDS -> previous
        !settings.allowGuesses -> previous.also { guard = noInformation }
        else -> emptyList()
      }
    if (cards.isEmpty() && !settings.allowGuesses) {
      onText(noInformation)
      return Answer(
        text = noInformation,
        sourceCards = emptyList(),
        images = emptyList(),
        isGuess = false,
      )
    }
    val prompt =
      LlmPrompt(
        systemInstruction = systemInstruction(cards, guard, settings),
        history = conversation.takeLast(maxHistoryTurns),
        message = question,
        maxOutputTokens = if (settings.shortenAnswers) SHORT_ANSWER_MAX_TOKENS else null,
      )
    val text = llm.generate(prompt, onText = onText)
    if (guard != null && sameSentence(text, noInformation)) {
      // The model admitted the carried-over cards do not cover the question.
      return Answer(text = text, sourceCards = emptyList(), images = emptyList(), isGuess = false)
    }
    return Answer(
      text = text,
      sourceCards = cards,
      images = cards.flatMap { knowledgeBase.imagesOf(it) }.distinctBy { it.id },
      isGuess = cards.isEmpty(),
    )
  }

  /** The App Text [key] in the Citizen's language, or [default] when the base has none. */
  private fun appText(key: String, settings: AnswerSettings, default: String): String =
    knowledgeBase.appText(key, settings.citizenLanguage)?.value ?: default

  /** [guard], when set, is the reply the model must give if [cards] do not answer the question. */
  private fun systemInstruction(
    cards: List<KnowledgeCard>,
    guard: String?,
    settings: AnswerSettings,
  ): String =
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
          val version = knowledgeBase.cardVersion(card, language)
          append("# ").append(version.value.title).append("\n\n").append(version.value.body)
          appendNeedTexts(knowledgeBase.needTexts(version, settings.citizenProfile.promptNeedIds))
          append("\n\n")
        }
        if (guard != null) {
          append("If these Knowledge Cards do not answer the question, reply only with: ")
            .append(guard)
            .append("\n\n")
        }
      }
      if (settings.shortenAnswers) append(SHORT_ANSWER_INSTRUCTION).append("\n\n")
      // A Guess has no card steps to choose from.
      if (cards.isNotEmpty()) {
        appendCitizenProfile(
          settings,
          appText(MOST_IMPORTANT_TEXT_KEY, settings, DEFAULT_MOST_IMPORTANT_TEXT),
        )
      }
      // Last, because small models follow the last instruction best.
      append("Answer in ").append(languageName(language)).append('.')
    }
}

/** App Text key of the answer to a question no Knowledge Card covers, while Guesses are off. */
const val NO_INFORMATION_TEXT_KEY = "assistant.noInformation"

/**
 * App Text key of the answer given while the card embeddings are still being computed, on first
 * launch or after a Sync.
 */
const val PREPARING_GUIDES_TEXT_KEY = "assistant.preparingGuides"

/**
 * A question no card covers with at most this many [words], like "A co dál?" or "What next?",
 * continues the last answer; "Jak upéct chleba?" has three.
 */
internal const val FOLLOW_UP_MAX_WORDS = 2

/** The number of words in [text], not counting one- and two-letter ones like "a", "co" or "is". */
internal fun words(text: String): Int = text.split(NON_WORD).count { it.length > 2 }

/** The cards the Assistant's last answer in [conversation] came from, if still in the base. */
internal fun previousAnswerCards(
  knowledgeBase: KnowledgeBase,
  conversation: List<Turn>,
): List<KnowledgeCard> {
  val ids = conversation.lastOrNull { it.speaker == Speaker.ASSISTANT }?.sourceCardIds.orEmpty()
  return ids.mapNotNull { id -> knowledgeBase.cards.firstOrNull { it.id == id } }
}

private val NON_WORD = Regex("[^\\p{L}\\p{N}]+")

/** Whether [a] and [b] are the same sentence, give or take case and closing punctuation. */
internal fun sameSentence(a: String, b: String): Boolean {
  fun normalize(s: String) = s.trim().trimEnd('.', '!', ' ').lowercase()
  return normalize(a) == normalize(b)
}

/** Used when the Knowledge Base has no [NO_INFORMATION_TEXT_KEY] App Text in any language. */
internal const val DEFAULT_NO_INFORMATION_TEXT = "I don't have information about this."

/** Used when the Knowledge Base has no [PREPARING_GUIDES_TEXT_KEY] App Text in any language. */
internal const val DEFAULT_PREPARING_GUIDES_TEXT =
  "I am still preparing the guides. Please ask again in a minute."

/**
 * Token limit of a shortened answer: room for about five sentences, since Czech takes two or
 * three tokens a word. It only cuts off a model that ignores the instruction to be brief.
 */
internal const val SHORT_ANSWER_MAX_TOKENS = 256

/** Asks for a short answer; given when answers are shortened, with [SHORT_ANSWER_MAX_TOKENS]. */
internal const val SHORT_ANSWER_INSTRUCTION =
  "Keep the answer short: at most five sentences or a short list of steps, " +
    "only what the person needs to do now."

/** The English name of [language], for telling the model which language to answer in. */
internal fun languageName(language: Language): String =
  Locale.forLanguageTag(language).getDisplayLanguage(Locale.ENGLISH).ifEmpty { language }
