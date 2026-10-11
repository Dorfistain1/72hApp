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
 * All wording of the app, in [citizenLanguage] (ADR-0003).
 *
 * A text comes from the [active] Knowledge Base; if that has no version of it at all, from the
 * [builtIn] one in the APK, so a Release that lacks a new text still shows it. Both go through
 * language resolution, so a missing translation falls back to the Fallback Language.
 */
class AppTexts(
  private val active: KnowledgeBase,
  private val builtIn: KnowledgeBase,
  val citizenLanguage: Language,
) {
  /**
   * The text for [key], with each `{name}` placeholder of [values] filled in. Never blank and
   * never the key: a text missing everywhere is [MISSING_APP_TEXT].
   */
  fun text(key: String, vararg values: Pair<String, Any>): String {
    val text =
      (active.appText(key, citizenLanguage) ?: builtIn.appText(key, citizenLanguage))?.value
        ?: return MISSING_APP_TEXT
    if (values.isEmpty()) return text
    val byName = values.associate { (name, value) -> name to value.toString() }
    return PLACEHOLDER.replace(text) { match ->
      byName[match.groupValues[1]] ?: match.value
    }
  }
}

/**
 * This Knowledge Base with each App Text it has no version of at all taken from [builtIn], the
 * same way [AppTexts] picks them; for the Assistant, whose own wording (e.g. the no-information
 * answer) is App Texts too. A Draft or Release that lacks a text then still gets the app's wording
 * in the Citizen's language instead of a built-in English default.
 */
fun KnowledgeBase.withBuiltInAppTexts(builtIn: KnowledgeBase): KnowledgeBase =
  copy(appTexts = builtIn.appTexts + appTexts.filterValues { it.isNotEmpty() })

/** Shown for a text no Knowledge Base has. BundledKnowledgeBaseTest keeps this from happening. */
const val MISSING_APP_TEXT = "…"

private val PLACEHOLDER = Regex("""\{(\w+)\}""")
