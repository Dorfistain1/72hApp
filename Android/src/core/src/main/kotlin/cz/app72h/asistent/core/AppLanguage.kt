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
 * The Citizen's language: the one picked in the app, else the phone's. A picked language the
 * Knowledge Base no longer offers is ignored. The phone's language is kept even when not offered,
 * since language resolution falls back from it.
 */
fun citizenLanguage(picked: Language?, phoneLanguage: Language, kb: KnowledgeBase): Language =
  picked?.takeIf { it in kb.languages } ?: phoneLanguage

/** The language the app is shown in for [citizenLanguage]; the one the picker marks. */
fun shownLanguage(citizenLanguage: Language, kb: KnowledgeBase): Language =
  if (citizenLanguage in kb.languages) citizenLanguage else kb.fallbackLanguage

/** One entry of the language picker. */
data class LanguageChoice(val language: Language, val name: String)

/** The languages of [kb] in snapshot order, each named in itself, e.g. "Čeština". */
fun languageChoices(kb: KnowledgeBase): List<LanguageChoice> =
  kb.languages.map { language ->
    val locale = Locale.forLanguageTag(language)
    val name = locale.getDisplayName(locale).ifBlank { language }
    LanguageChoice(language, name.replaceFirstChar { it.titlecase(locale) })
  }
