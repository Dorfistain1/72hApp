/*
 * Copyright 2025 Google LLC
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

package cz.app72h.asistent.data

import androidx.datastore.core.DataStore
import cz.app72h.asistent.core.CitizenProfile
import cz.app72h.asistent.proto.CitizenProfileData
import cz.app72h.asistent.proto.Settings
import cz.app72h.asistent.proto.Skill
import cz.app72h.asistent.proto.Skills
import cz.app72h.asistent.proto.Theme
import cz.app72h.asistent.proto.UserData
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.runBlocking

interface DataStoreRepository {

  fun saveTheme(theme: Theme)

  fun readTheme(): Theme

  /** Whether the Citizen switched Guesses on; off by default. */
  fun readAllowGuesses(): Boolean

  fun saveAllowGuesses(allow: Boolean)

  /** Whether answers are shortened; on unless the Citizen switched it off. */
  fun readShortenAnswers(): Boolean

  fun saveShortenAnswers(shorten: Boolean)

  /** Whether the Assistant runs on the GPU, for whichever model; off (the CPU) by default. */
  fun readUseGpu(): Boolean

  fun saveUseGpu(useGpu: Boolean)

  /** The app language the Citizen picked; null until they pick one. */
  fun readAppLanguage(): String?

  fun saveAppLanguage(language: String)

  /** The hash of the Release the Citizen postponed; null if none. */
  fun readPostponedRelease(): String?

  fun savePostponedRelease(hash: String)

  /** The Citizen Profile ("About Me"); empty and off until the Citizen writes one. */
  fun readCitizenProfile(): CitizenProfile

  /** The Citizen Profile, again on every save. */
  fun citizenProfile(): Flow<CitizenProfile>

  fun saveCitizenProfile(profile: CitizenProfile)

  /** Whether the optional "About Me" step is still to be offered after Preparation. */
  fun readOfferAboutMeAfterPreparation(): Boolean

  fun saveOfferAboutMeAfterPreparation(offer: Boolean)

  fun addSkill(skill: Skill)

  fun setSkills(skills: List<Skill>)

  fun setSkillSelected(skill: Skill, selected: Boolean)

  fun setAllSkillsSelected(selected: Boolean)

  fun getAllSkills(): List<Skill>

  fun deleteSkill(name: String)

  suspend fun deleteSkills(names: Set<String>)

}

/** Repository for managing data using Proto DataStore. */
class DefaultDataStoreRepository(
  private val dataStore: DataStore<Settings>,
  private val userDataDataStore: DataStore<UserData>,
  private val skillsDataStore: DataStore<Skills>,
  private val citizenProfileDataStore: DataStore<CitizenProfileData>,
) : DataStoreRepository {

  override fun saveTheme(theme: Theme) {
    runBlocking {
      dataStore.updateData { settings -> settings.toBuilder().setTheme(theme).build() }
    }
  }

  override fun readTheme(): Theme {
    return runBlocking {
      val settings = dataStore.data.first()
      val curTheme = settings.theme
      // Use "auto" as the default theme.
      if (curTheme == Theme.THEME_UNSPECIFIED) Theme.THEME_AUTO else curTheme
    }
  }

  override fun readAllowGuesses(): Boolean = runBlocking { dataStore.data.first().allowGuesses }

  override fun saveAllowGuesses(allow: Boolean) {
    runBlocking {
      dataStore.updateData { settings -> settings.toBuilder().setAllowGuesses(allow).build() }
    }
  }

  override fun readShortenAnswers(): Boolean =
    runBlocking { !dataStore.data.first().fullLengthAnswers }

  override fun saveShortenAnswers(shorten: Boolean) {
    runBlocking {
      dataStore.updateData { settings ->
        settings.toBuilder().setFullLengthAnswers(!shorten).build()
      }
    }
  }

  override fun readUseGpu(): Boolean = runBlocking { dataStore.data.first().useGpu }

  override fun saveUseGpu(useGpu: Boolean) {
    runBlocking {
      dataStore.updateData { settings -> settings.toBuilder().setUseGpu(useGpu).build() }
    }
  }

  override fun readAppLanguage(): String? =
    runBlocking { dataStore.data.first().appLanguage.ifEmpty { null } }

  override fun saveAppLanguage(language: String) {
    runBlocking {
      dataStore.updateData { settings -> settings.toBuilder().setAppLanguage(language).build() }
    }
  }

  override fun readPostponedRelease(): String? =
    runBlocking { dataStore.data.first().postponedRelease.ifEmpty { null } }

  override fun savePostponedRelease(hash: String) {
    runBlocking {
      dataStore.updateData { settings -> settings.toBuilder().setPostponedRelease(hash).build() }
    }
  }

  override fun readCitizenProfile(): CitizenProfile = runBlocking { citizenProfile().first() }

  override fun citizenProfile(): Flow<CitizenProfile> =
    citizenProfileDataStore.data.map { data ->
      CitizenProfile(
        text = data.text,
        enabled = data.enabled,
        needIds = data.needIdsList.toSet(),
        matchedText = data.matchedText.ifEmpty { null },
        matchedNeedIds = data.matchedNeedIdsList.toSet(),
      )
    }

  override fun saveCitizenProfile(profile: CitizenProfile) {
    runBlocking {
      citizenProfileDataStore.updateData { data ->
        data
          .toBuilder()
          .setText(profile.text)
          .setEnabled(profile.enabled)
          .clearNeedIds()
          .addAllNeedIds(profile.needIds.sorted())
          .setMatchedText(profile.matchedText.orEmpty())
          .clearMatchedNeedIds()
          .addAllMatchedNeedIds(profile.matchedNeedIds.sorted())
          .build()
      }
    }
  }

  override fun readOfferAboutMeAfterPreparation(): Boolean =
    runBlocking { citizenProfileDataStore.data.first().offerAfterPreparation }

  override fun saveOfferAboutMeAfterPreparation(offer: Boolean) {
    runBlocking {
      citizenProfileDataStore.updateData { data ->
        data.toBuilder().setOfferAfterPreparation(offer).build()
      }
    }
  }

  override fun addSkill(skill: Skill) {
    runBlocking {
      skillsDataStore.updateData { skills ->
        val newSkills = buildList {
          add(skill)
          addAll(skills.skillList)
        }
        skills.toBuilder().clearSkill().addAllSkill(newSkills).build()
      }
    }
  }

  override fun setSkills(skills: List<Skill>) {
    runBlocking {
      skillsDataStore.updateData { curSkills ->
        curSkills.toBuilder().clearSkill().addAllSkill(skills).build()
      }
    }
  }

  override fun setSkillSelected(skill: Skill, selected: Boolean) {
    runBlocking {
      skillsDataStore.updateData { skills ->
        val newSkills =
          skills.skillList.map { curSkill ->
            if (curSkill.name == skill.name) {
              curSkill.toBuilder().setSelected(selected).setUserModifiedSelection(true).build()
            } else {
              curSkill
            }
          }
        Skills.newBuilder().addAllSkill(newSkills).build()
      }
    }
  }

  override fun setAllSkillsSelected(selected: Boolean) {
    runBlocking {
      skillsDataStore.updateData { skills ->
        val newSkills =
          skills.skillList.map { curSkill ->
            curSkill.toBuilder().setSelected(selected).setUserModifiedSelection(true).build()
          }
        Skills.newBuilder().addAllSkill(newSkills).build()
      }
    }
  }

  override fun getAllSkills(): List<Skill> {
    return runBlocking { skillsDataStore.data.first().skillList }
  }

  override fun deleteSkill(name: String) {
    runBlocking {
      skillsDataStore.updateData { skills ->
        val newSkills = skills.skillList.filter { it.name != name }
        Skills.newBuilder().addAllSkill(newSkills).build()
      }
    }
  }

  override suspend fun deleteSkills(names: Set<String>) {
    skillsDataStore.updateData { skills ->
      val newSkills = skills.skillList.filter { it.name !in names }
      skills.toBuilder().clearSkill().addAllSkill(newSkills).build()
    }
  }
}
