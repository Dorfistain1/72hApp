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
 * after the Assistant Instructions, to choose and order Knowledge Card steps and to fit the wording
 * to this person (e.g. simpler words for a senior); never to add facts. Card search never sees it:
 * a long profile could drown the question and pull in the wrong cards.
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
 * Appends the Citizen Profile of [settings], if any, framed so it may change how card steps are
 * chosen, ordered and worded, never what they say.
 */
internal fun StringBuilder.appendCitizenProfile(settings: AnswerSettings) {
  val profile = settings.citizenProfile.promptText ?: return
  append(
      "Citizen's situation (use it to choose and order card steps and to fit the wording to " +
        "this person; never add facts): "
    )
    .append(profile)
    .append("\n\n")
}
