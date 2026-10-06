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

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StartModelTest {
  private val gemma = Model(name = "Gemma-4-E2B-it")
  private val qwen = Model(name = "Qwen2.5-1.5B-Instruct")

  @Test
  fun prefersAModelThatIsAlreadyDownloaded() {
    assertEquals(qwen, pickStartModel(listOf(gemma, qwen), isDownloaded = { it == qwen }))
  }

  @Test
  fun fallsBackToTheFirstModelInTheList() {
    assertEquals(gemma, pickStartModel(listOf(gemma, qwen), isDownloaded = { false }))
  }

  @Test
  fun noModelsMeansNoStartModel() {
    assertNull(pickStartModel(emptyList(), isDownloaded = { true }))
  }

  @Test
  fun theDevelopersChosenModelWinsEvenWhenNotDownloaded() {
    assertEquals(
      gemma,
      pickStartModel(listOf(gemma, qwen), isDownloaded = { it == qwen }, preferred = gemma.name),
    )
  }

  @Test
  fun aPreferredModelThatIsNotInTheListIsIgnored() {
    assertEquals(
      qwen,
      pickStartModel(listOf(gemma, qwen), isDownloaded = { it == qwen }, preferred = "Gemma3-1B"),
    )
  }
}
