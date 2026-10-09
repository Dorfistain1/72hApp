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
import org.junit.Test

class ChooseAcceleratorTest {
  private val cpuAndGpu = listOf(Accelerator.CPU, Accelerator.GPU)

  @Test
  fun runsOnTheCpuUnlessTheCitizenAsksForTheGpu() {
    assertEquals(Accelerator.CPU, chooseAccelerator(useGpu = false, supported = cpuAndGpu))
  }

  @Test
  fun runsOnTheGpuWhenTheCitizenAsksAndTheModelSupportsIt() {
    assertEquals(Accelerator.GPU, chooseAccelerator(useGpu = true, supported = cpuAndGpu))
  }

  @Test
  fun theCpuWinsEvenWhenTheAllowlistListsTheGpuFirst() {
    assertEquals(
      Accelerator.CPU,
      chooseAccelerator(useGpu = false, supported = listOf(Accelerator.GPU, Accelerator.CPU)),
    )
  }

  @Test
  fun fallsBackToTheCpuWhenTheModelDoesNotSupportTheGpu() {
    assertEquals(
      Accelerator.CPU,
      chooseAccelerator(useGpu = true, supported = listOf(Accelerator.CPU)),
    )
  }

  @Test
  fun aModelWithoutTheCpuRunsOnWhatItSupports() {
    assertEquals(
      Accelerator.NPU,
      chooseAccelerator(useGpu = false, supported = listOf(Accelerator.NPU)),
    )
  }
}
