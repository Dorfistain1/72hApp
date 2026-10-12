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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeveloperOptionsTest {
  private val models = listOf("Gemma-4-E2B-it", "Qwen2.5-1.5B-Instruct")

  /** Stands in for the phone's settings storage, which outlives the app process. */
  private class InMemoryStore(var stored: DeveloperChoice = DeveloperChoice()) :
    DeveloperChoiceStore {
    override fun read() = stored

    override fun write(choice: DeveloperChoice) {
      stored = choice
    }
  }

  private val strongPhone = Device(ramGb = 8, freeStorageBytes = 10_000_000_000L)

  @Test
  fun aWeakPhoneIsSimulatedWithTooLittleRamForTheAssistantAfterARestart() {
    val store = InMemoryStore()
    DeveloperOptions(Flavour.DEV, store).simulateWeakPhone(true)

    val afterRestart = DeveloperOptions(Flavour.DEV, store)

    assertTrue(afterRestart.simulatesWeakPhone())
    val device = afterRestart.device(strongPhone)
    assertEquals(WEAK_PHONE_RAM_GB, device.ramGb)
    assertEquals(strongPhone.freeStorageBytes, device.freeStorageBytes)
    assertEquals(PreparationPlan.TipsOnly, planPreparation(device, listOf(PreparationModel("Qwen", Tier.CARD_SEARCH, 1L))))
  }

  @Test
  fun switchedOffThePhoneIsItself() {
    val options = DeveloperOptions(Flavour.DEV, InMemoryStore())
    options.simulateWeakPhone(true)
    options.simulateWeakPhone(false)

    assertFalse(options.simulatesWeakPhone())
    assertEquals(strongPhone, options.device(strongPhone))
  }

  @Test
  fun theProdBuildNeverSimulatesAWeakPhone() {
    val store = InMemoryStore(DeveloperChoice(weakPhone = true))
    val options = DeveloperOptions(Flavour.PROD, store)

    assertFalse(options.simulatesWeakPhone())
    assertEquals(strongPhone, options.device(strongPhone))
    options.simulateWeakPhone(true)
    assertEquals(DeveloperChoice(weakPhone = true), store.stored)
  }

  @Test
  fun withoutAChoiceTheDevBuildPrefersNoModel() {
    assertNull(DeveloperOptions(Flavour.DEV, InMemoryStore()).preferredModel(models))
  }

  @Test
  fun theModelChosenInTheDevBuildIsPreferredAfterARestart() {
    val store = InMemoryStore()
    DeveloperOptions(Flavour.DEV, store).chooseModel("Qwen2.5-1.5B-Instruct")

    val afterRestart = DeveloperOptions(Flavour.DEV, store)

    assertEquals("Qwen2.5-1.5B-Instruct", afterRestart.preferredModel(models))
  }

  @Test
  fun aChosenModelThatIsNoLongerOfferedIsIgnored() {
    val options = DeveloperOptions(Flavour.DEV, InMemoryStore())
    options.chooseModel("Gemma3-1B-IT")

    assertNull(options.preferredModel(models))
  }

  @Test
  fun theProdBuildNeverAppliesADeveloperChoice() {
    // E.g. settings restored from a backup of a dev install.
    val store = InMemoryStore(DeveloperChoice(modelName = "Qwen2.5-1.5B-Instruct"))

    assertNull(DeveloperOptions(Flavour.PROD, store).preferredModel(models))
  }

  @Test
  fun theProdBuildStoresNoDeveloperChoice() {
    val store = InMemoryStore()
    DeveloperOptions(Flavour.PROD, store).chooseModel("Qwen2.5-1.5B-Instruct")

    assertEquals(DeveloperChoice(), store.stored)
  }

  @Test
  fun theDevBuildOffersBothEngines() {
    assertEquals(
      listOf(AnswerEngine.CARD_SEARCH, AnswerEngine.SKILLS),
      DeveloperOptions(Flavour.DEV, InMemoryStore()).offeredEngines,
    )
  }

  @Test
  fun theProdBuildOffersNoEngineToChoose() {
    assertEquals(
      emptyList<AnswerEngine>(),
      DeveloperOptions(Flavour.PROD, InMemoryStore()).offeredEngines,
    )
  }

  @Test
  fun theEngineChosenInTheDevBuildIsUsedAfterARestart() {
    val store = InMemoryStore()
    DeveloperOptions(Flavour.DEV, store).chooseEngine(AnswerEngine.CARD_SEARCH)

    assertEquals(AnswerEngine.CARD_SEARCH, DeveloperOptions(Flavour.DEV, store).engine())
  }

  @Test
  fun anEngineThisBuildDoesNotKnowFallsBackToCardSearch() {
    // E.g. chosen in a newer dev build, then an older one installed over it.
    val store = InMemoryStore(DeveloperChoice(engineId = "telepathy"))

    assertEquals(AnswerEngine.CARD_SEARCH, DeveloperOptions(Flavour.DEV, store).engine())
  }

  @Test
  fun theProdBuildAnswersWithCardSearchWhateverIsStored() {
    val store = InMemoryStore(DeveloperChoice(engineId = "telepathy"))

    assertEquals(AnswerEngine.CARD_SEARCH, DeveloperOptions(Flavour.PROD, store).engine())
  }

  @Test
  fun theProdBuildAnswersWithTheEngineOfTheModelsTier() {
    val store = InMemoryStore(DeveloperChoice(engineId = AnswerEngine.CARD_SEARCH.id))

    assertEquals(
      AnswerEngine.SKILLS,
      DeveloperOptions(Flavour.PROD, store).engine(default = AnswerEngine.SKILLS),
    )
  }

  @Test
  fun withoutAChoiceTheDevBuildAnswersWithTheEngineOfTheModelsTier() {
    assertEquals(
      AnswerEngine.SKILLS,
      DeveloperOptions(Flavour.DEV, InMemoryStore()).engine(default = AnswerEngine.SKILLS),
    )
  }

  @Test
  fun theEngineChosenInTheDevBuildWinsOverTheModelsTier() {
    val store = InMemoryStore(DeveloperChoice(engineId = AnswerEngine.CARD_SEARCH.id))

    assertEquals(
      AnswerEngine.CARD_SEARCH,
      DeveloperOptions(Flavour.DEV, store).engine(default = AnswerEngine.SKILLS),
    )
  }

  @Test
  fun choosingTheEngineKeepsTheChosenModel() {
    val options = DeveloperOptions(Flavour.DEV, InMemoryStore())
    options.chooseModel("Qwen2.5-1.5B-Instruct")
    options.chooseEngine(AnswerEngine.CARD_SEARCH)

    assertEquals("Qwen2.5-1.5B-Instruct", options.preferredModel(models))
  }
}
