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
 * The on-device Assistant the Citizen converses with. Each answer engine (card search, Skills)
 * implements this one interface, so the chat does not care which engine answers.
 */
interface Assistant {
  /**
   * Answers the Citizen's [question], given the [conversation] so far (oldest first, without the
   * question). [onText] receives the answer text piece by piece while it is generated.
   */
  suspend fun answer(
    question: String,
    conversation: List<Turn>,
    settings: AnswerSettings,
    onText: (String) -> Unit = {},
  ): Answer
}

data class AnswerSettings(
  val citizenLanguage: Language,
  /**
   * Whether a question no Knowledge Card covers gets a Guess. When false, the Assistant answers
   * with the [NO_INFORMATION_TEXT_KEY] App Text instead. Off by default: the small on-device models
   * give poor answers outside the Knowledge Cards.
   */
  val allowGuesses: Boolean = false,
  /** Whether answers are kept short, by instruction and by a token limit. */
  val shortenAnswers: Boolean = true,
  /** What the Citizen wrote in "About Me"; in the prompt only while on and not empty. */
  val citizenProfile: CitizenProfile = CitizenProfile(),
)

data class Answer(
  val text: String,
  /** The Knowledge Cards the answer is based on; empty for a Guess. */
  val sourceCards: List<KnowledgeCard>,
  /** Exactly the images attached to [sourceCards], never chosen by the model. */
  val images: List<CardImage>,
  /** True when no Knowledge Card backs the answer, so the Citizen must be warned. */
  val isGuess: Boolean,
)

data class Turn(
  val speaker: Speaker,
  val text: String,
  /** For an Assistant turn, the ids of the Knowledge Cards it was answered from. */
  val sourceCardIds: List<String> = emptyList(),
)

enum class Speaker {
  CITIZEN,
  ASSISTANT,
}
