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

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PreparationTest {
  private val gemma = PreparationModel("Gemma-4-E2B-it", Tier.SKILLS, downloadBytes = 2_920 * MB)
  private val qwen =
    PreparationModel("Qwen2.5-1.5B-Instruct", Tier.CARD_SEARCH, downloadBytes = 1_930 * MB)
  private val models = listOf(gemma, qwen)

  private fun plan(ramGb: Int, freeBytes: Long = 64 * GB) =
    planPreparation(Device(ramGb = ramGb, freeStorageBytes = freeBytes), models)

  @Test
  fun aPhoneWith8GbGetsGemmaWithSkills() {
    val plan = plan(ramGb = 8) as PreparationPlan.Download

    assertEquals(Tier.SKILLS, plan.tier)
    assertEquals(gemma, plan.model)
  }

  @Test
  fun aPhoneWithMoreThan8GbAlsoGetsGemma() {
    assertEquals(Tier.SKILLS, plan(ramGb = 12).tier)
  }

  @Test
  fun aPhoneWith6To8GbGetsTheSmallModelWithCardSearch() {
    for (ramGb in listOf(6, 7)) {
      val plan = plan(ramGb = ramGb) as PreparationPlan.Download

      assertEquals(Tier.CARD_SEARCH, plan.tier)
      assertEquals(qwen, plan.model)
    }
  }

  @Test
  fun aPhoneBelow6GbGetsTipsOnly() {
    for (ramGb in listOf(2, 4, 5)) {
      assertEquals(PreparationPlan.TipsOnly, plan(ramGb = ramGb))
    }
  }

  @Test
  fun tipsOnlyDownloadsNothing() {
    // Not even the embedding model (#21): the Tips reader works without it.
    assertNull(plan(ramGb = 4).model)
  }

  @Test
  fun aStrongPhoneWithoutRoomForGemmaGetsTheSmallModelIfItFits() {
    val plan = plan(ramGb = 8, freeBytes = 2_600 * MB) as PreparationPlan.Download

    assertEquals(Tier.CARD_SEARCH, plan.tier)
    assertEquals(0L, plan.missingBytes)
  }

  @Test
  fun withoutRoomForAnyModelThePhoneIsToldHowMuchToFreeForItsBestModel() {
    val plan = plan(ramGb = 8, freeBytes = 1_000 * MB) as PreparationPlan.Download

    assertEquals(gemma, plan.model)
    assertEquals(2_920 * MB + SPACE_RESERVE_BYTES - 1_000 * MB, plan.missingBytes)
  }

  @Test
  fun aTierWithoutAModelFallsToTheNextOne() {
    val plan =
      planPreparation(Device(ramGb = 8, freeStorageBytes = 64 * GB), listOf(qwen))
        as PreparationPlan.Download

    assertEquals(qwen, plan.model)
  }

  @Test
  fun noModelForThePhoneMeansTipsOnly() {
    val plan = planPreparation(Device(ramGb = 6, freeStorageBytes = 64 * GB), listOf(gemma))

    assertEquals(PreparationPlan.TipsOnly, plan)
  }

  @Test
  fun freeSpaceKeepsAReserveForThePhone() {
    assertEquals(0L, missingSpace(downloadBytes = GB, freeBytes = GB + SPACE_RESERVE_BYTES))
    assertEquals(1L, missingSpace(downloadBytes = GB, freeBytes = GB + SPACE_RESERVE_BYTES - 1))
  }

  @Test
  fun advertisedRamIsUsedWhenThePhoneReportsIt() {
    assertEquals(8, ramGigabytes(totalBytes = 7_300 * MIB, advertisedBytes = 8 * GIB))
  }

  @Test
  fun withoutAdvertisedRamTheTotalIsRoundedUpToWholeGigabytes() {
    // The kernel keeps some memory for itself: an 8 GB phone reports about 7.3 GiB in total.
    assertEquals(8, ramGigabytes(totalBytes = 7_300 * MIB, advertisedBytes = 0))
    assertEquals(6, ramGigabytes(totalBytes = 5_500 * MIB, advertisedBytes = 0))
    assertEquals(4, ramGigabytes(totalBytes = 3_600 * MIB, advertisedBytes = 0))
  }

  @Test
  fun eachTierHasItsAnswerEngine() {
    assertEquals(AnswerEngine.SKILLS, Tier.SKILLS.engine)
    assertEquals(AnswerEngine.CARD_SEARCH, Tier.CARD_SEARCH.engine)
    assertNull(Tier.TIPS_ONLY.engine)
  }

  @Test
  fun aTierIsFoundByItsStoredId() {
    assertEquals(Tier.SKILLS, Tier.fromId("skills"))
    assertEquals(Tier.CARD_SEARCH, Tier.fromId("card_search"))
    assertNull(Tier.fromId("unknown"))
    assertNull(Tier.fromId(null))
  }

  private companion object {
    const val MB = 1_000_000L
    const val GB = 1_000_000_000L
    const val MIB = 1L shl 20
    const val GIB = 1L shl 30
  }
}
