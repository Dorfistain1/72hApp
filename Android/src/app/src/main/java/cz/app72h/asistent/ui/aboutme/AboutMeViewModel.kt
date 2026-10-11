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

package cz.app72h.asistent.ui.aboutme

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.app72h.asistent.core.CitizenProfile
import cz.app72h.asistent.data.CardSearchRepository
import cz.app72h.asistent.data.DataStoreRepository
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.data.Model
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.async

private const val TAG = "AGAboutMeViewModel"

/** A Need of the Knowledge Base as "My needs" lists it: its name in the Citizen's language. */
data class ShownNeed(val id: String, val name: String)

/**
 * Reads and saves the Citizen Profile with its confirmed Needs, and matches a new text against the
 * Needs with the embedding model to tick the ones it suggests (ADR-0005); without the embedding
 * model, as on a Tips-only phone, nothing is ticked.
 */
@HiltViewModel
class AboutMeViewModel
@Inject
constructor(
  private val dataStoreRepository: DataStoreRepository,
  private val knowledgeBaseRepository: KnowledgeBaseRepository,
  private val cardSearchRepository: CardSearchRepository,
) : ViewModel() {
  /** The stored profile, without Needs the Knowledge Base no longer has. */
  fun read(): CitizenProfile =
    dataStoreRepository.readCitizenProfile().keepingNeedsOf(knowledgeBaseRepository.knowledgeBase)

  /** Every Need of the Knowledge Base, in its order. */
  fun needs(): List<ShownNeed> {
    val kb = knowledgeBaseRepository.knowledgeBase
    val language = knowledgeBaseRepository.citizenLanguage()
    // A valid Need has a name in at least one language.
    return kb.needs.map { ShownNeed(it.id, kb.resolve(it.names, language)!!.value) }
  }

  /**
   * [profile] with the Needs its text matches ticked, matching only Needs it was not matched
   * against yet ([CitizenProfile.needsToMatch]), with the embedding model that came with [model];
   * unchanged when there is nothing to match or no embedding model.
   * Runs in [viewModelScope], so leaving the screen midway does not lose it.
   */
  suspend fun match(profile: CitizenProfile, model: Model?): CitizenProfile {
    val needs = profile.needsToMatch(knowledgeBaseRepository.knowledgeBase)
    if (needs.isEmpty()) return profile
    return viewModelScope
      .async {
        try {
          cardSearchRepository.matchNeeds(model, needs, profile.text)?.let { matched ->
            profile.withMatchedNeeds(matched, against = needs.mapTo(mutableSetOf()) { it.id })
          } ?: profile
        } catch (e: Exception) {
          // The Citizen can still tick by hand; the next save tries again.
          Log.e(TAG, "Matching the Needs failed", e)
          profile
        }
      }
      .await()
  }

  fun save(profile: CitizenProfile) = dataStoreRepository.saveCitizenProfile(profile)

  /** The "About Me" step after Preparation is done, saved or skipped. */
  fun stopOfferingAfterPreparation() = dataStoreRepository.saveOfferAboutMeAfterPreparation(false)
}
