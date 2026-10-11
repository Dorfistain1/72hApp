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
 * The Citizen Profile ("About Me"): what the Citizen wrote about their own situation, kept only on
 * the phone. While [enabled] and not blank, both answer engines put it into the system instruction
 * of an answer from cards, last before the answer language: the model gives the card steps as
 * written and adds one line repeating the step that matters most for this person. It never adds
 * facts; Gemma-4-E2B wrote broken Czech when asked to word that line itself. Card search never
 * sees the profile: a long one could drown the question and pull in the wrong cards.
 */
data class CitizenProfile(val text: String = "", val enabled: Boolean = false) {
  /** What the Assistant gets: the text, at most [CITIZEN_PROFILE_MAX_LENGTH] chars; null if none. */
  val promptText: String?
    get() = capped(text).trim().takeIf { enabled && it.isNotEmpty() }

  /**
   * The profile with [newText], cut to [CITIZEN_PROFILE_MAX_LENGTH]. Filling an empty box switches
   * it on; a profile the Citizen switched off stays off.
   */
  fun edited(newText: String): CitizenProfile {
    val cut = capped(newText)
    return CitizenProfile(cut, enabled = enabled || (text.isBlank() && cut.isNotBlank()))
  }
}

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
