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

package cz.app72h.asistent.data

import cz.app72h.asistent.core.Tier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StartModelTest {
  private val gemma = Model(name = "Gemma-4-E2B-it", tier = Tier.SKILLS)
  private val qwen = Model(name = "Qwen2.5-1.5B-Instruct", tier = Tier.CARD_SEARCH)
  private val models = listOf(qwen, gemma)

  private fun pick(downloaded: Set<Model>, ramGb: Int = 8, preferred: String? = null) =
    pickStartModel(models, isDownloaded = { it in downloaded }, ramGb = ramGb, preferred = preferred)

  @Test
  fun opensTheBestDownloadedModelThePhoneSupports() {
    assertEquals(gemma, pick(downloaded = setOf(gemma, qwen), ramGb = 8))
  }

  @Test
  fun aModelTooBigForThePhoneIsPassedOverIfAnotherIsDownloaded() {
    assertEquals(qwen, pick(downloaded = setOf(gemma, qwen), ramGb = 6))
  }

  @Test
  fun aModelTooBigForThePhoneStillOpensIfItIsTheOnlyOneDownloaded() {
    // Chosen under "Advanced" in Preparation.
    assertEquals(gemma, pick(downloaded = setOf(gemma), ramGb = 4))
  }

  @Test
  fun neverOpensAModelThatIsNotDownloadedWhenAnotherIs() {
    assertEquals(qwen, pick(downloaded = setOf(qwen), ramGb = 8))
  }

  @Test
  fun theDevelopersChosenModelWinsWhenItIsDownloaded() {
    assertEquals(qwen, pick(downloaded = setOf(gemma, qwen), preferred = qwen.name))
  }

  @Test
  fun theDevelopersChosenModelIsIgnoredWhenNotDownloaded() {
    assertEquals(qwen, pick(downloaded = setOf(qwen), preferred = gemma.name))
  }

  @Test
  fun aPreferredModelThatIsNotInTheListIsIgnored() {
    assertEquals(gemma, pick(downloaded = setOf(gemma, qwen), preferred = "Gemma3-1B"))
  }

  @Test
  fun withNothingDownloadedFallsBackToTheFirstModelInTheList() {
    assertEquals(qwen, pick(downloaded = emptySet()))
  }

  @Test
  fun noModelsMeansNoStartModel() {
    assertNull(pickStartModel(emptyList(), isDownloaded = { true }, ramGb = 8))
  }
}
