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
 * The one language rule of the app: the Citizen's language, else the Fallback Language, else any
 * existing version (the first in [languageOrder], so the choice is stable).
 *
 * Returns null only when [versions] is empty.
 */
fun <T> resolveLanguage(
  versions: Map<Language, T>,
  citizenLanguage: Language,
  fallbackLanguage: Language,
  languageOrder: List<Language>,
): Localized<T>? {
  val language =
    sequenceOf(citizenLanguage, fallbackLanguage)
      .plus(languageOrder)
      .plus(versions.keys)
      .firstOrNull { it in versions } ?: return null
  return Localized(language, versions.getValue(language))
}
