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
 * The Citizen Profile ("About Me"): what the Citizen wrote about their own situation and the Needs
 * they confirmed ("My needs"), kept only on the phone. One switch, [enabled], turns both off.
 *
 * While on and not blank, both answer engines put the text into the system instruction of an
 * answer from cards, last before the answer language: the model gives the card steps as written
 * and adds one line repeating the step that matters most for this person. It never adds facts;
 * Gemma-4-E2B wrote broken Czech when asked to word that line itself. Card search never sees the
 * profile: a long one could drown the question and pull in the wrong cards.
 *
 * The confirmed Needs ([needIds]) add the Authors' Need texts of the cards an answer uses
 * (ADR-0005). Matching the text against the Needs only ever ticks more of them
 * ([withMatchedNeeds]), and only once per text ([needsMatching]), so a Need the Citizen unticked
 * stays unticked until they change what they wrote.
 */
data class CitizenProfile(
  val text: String = "",
  val enabled: Boolean = false,
  /** Ids of the Needs the Citizen confirmed. */
  val needIds: Set<String> = emptySet(),
  /** The [text] Needs were last matched against; null if never. */
  val matchedText: String? = null,
) {
  /** What the Assistant gets: the text, at most [CITIZEN_PROFILE_MAX_LENGTH] chars; null if none. */
  val promptText: String?
    get() = capped(text).trim().takeIf { enabled && it.isNotEmpty() }

  /** The confirmed Needs whose texts answers get; none while the profile is off. */
  val promptNeedIds: Set<String>
    get() = if (enabled) needIds else emptySet()

  /** Nothing written and no Need ticked: there is nothing to switch on. */
  val isEmpty: Boolean
    get() = text.isBlank() && needIds.isEmpty()

  /**
   * Whether the text is new since Needs were last matched against it. Case, spaces and
   * punctuation do not make it new, so tidying it up never ticks again what the Citizen unticked.
   */
  val needsMatching: Boolean
    get() = text.isNotBlank() && matchKey(text) != matchedText?.let(::matchKey)

  /**
   * The profile with [newText], cut to [CITIZEN_PROFILE_MAX_LENGTH]. Filling an empty profile
   * switches it on; a profile the Citizen switched off stays off.
   */
  fun edited(newText: String): CitizenProfile {
    val cut = capped(newText)
    return copy(text = cut, enabled = enabled || (isEmpty && cut.isNotBlank()))
  }

  /** The profile with the Need [id] ticked or not; like [edited], filling an empty one switches it on. */
  fun withNeed(id: String, ticked: Boolean): CitizenProfile =
    copy(
      needIds = if (ticked) needIds + id else needIds - id,
      enabled = enabled || (isEmpty && ticked),
    )

  /** The profile with the [matched] Needs ticked too, its text marked as matched. Never unticks. */
  fun withMatchedNeeds(matched: Set<String>): CitizenProfile =
    copy(needIds = needIds + matched, matchedText = text)

  /** The profile without the confirmed Needs [knowledgeBase] no longer has, e.g. after a Sync. */
  fun keepingNeedsOf(knowledgeBase: KnowledgeBase): CitizenProfile {
    val known = knowledgeBase.needs.map { it.id }.toSet()
    return copy(needIds = needIds.filterTo(mutableSetOf()) { it in known })
  }
}

/** [text]'s words, lowercase and single-spaced, without punctuation. */
private fun matchKey(text: String): String =
  text.lowercase().split(NON_WORD).filter { it.isNotEmpty() }.joinToString(" ")

private val NON_WORD = Regex("[^\\p{L}\\p{N}]+")

/** The most chars the Citizen Profile may hold. */
const val CITIZEN_PROFILE_MAX_LENGTH = 500

/** [text] cut to [CITIZEN_PROFILE_MAX_LENGTH], never in the middle of a two-char character. */
private fun capped(text: String): String {
  if (text.length <= CITIZEN_PROFILE_MAX_LENGTH) return text
  val end =
    if (text[CITIZEN_PROFILE_MAX_LENGTH - 1].isHighSurrogate()) CITIZEN_PROFILE_MAX_LENGTH - 1
    else CITIZEN_PROFILE_MAX_LENGTH
  return text.substring(0, end)
}

/**
 * Appends the Citizen Profile of [settings], if any: the card steps stay as written, and one last
 * line starting with [mostImportant] repeats the step that matters most for this person.
 */
internal fun StringBuilder.appendCitizenProfile(settings: AnswerSettings, mostImportant: String) {
  val profile = settings.citizenProfile.promptText ?: return
  append("The person asking wrote about themselves: \"").append(profile).append("\"\n")
  append("Give the card steps as written. Then add one last line: \"")
    .append(mostImportant)
    .append(
      "\" followed by the one card step, copied word for word, that matters most for this " +
        "person's situation.\n\n"
    )
}

/** App Text key of the start of the line that repeats the card step that matters most. */
const val MOST_IMPORTANT_TEXT_KEY = "assistant.mostImportant"

/** Used when the Knowledge Base has no [MOST_IMPORTANT_TEXT_KEY] App Text in any language. */
internal const val DEFAULT_MOST_IMPORTANT_TEXT = "What matters most for you:"
