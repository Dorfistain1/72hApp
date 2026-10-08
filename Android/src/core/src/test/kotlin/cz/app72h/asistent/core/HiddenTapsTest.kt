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
import org.junit.Test

class HiddenTapsTest {
  /** Taps at [times] (ms); the indexes of the taps that opened the screen. */
  private fun opensAt(vararg times: Long): List<Int> {
    val taps = HiddenTaps(required = 3, maxGapMs = 500)
    return times.withIndex().filter { (_, time) -> taps.tap(time) }.map { it.index }
  }

  @Test
  fun quickTapsOpenOnTheLastRequiredTap() {
    assertEquals(listOf(2), opensAt(0, 200, 400))
  }

  @Test
  fun tooFewTapsDoNotOpen() {
    assertEquals(emptyList<Int>(), opensAt(0, 200))
  }

  @Test
  fun aPauseStartsTheCountAgain() {
    assertEquals(listOf(4), opensAt(0, 200, 1000, 1200, 1400))
  }

  @Test
  fun afterOpeningTheCountStartsAgain() {
    assertEquals(listOf(2, 5), opensAt(0, 100, 200, 300, 400, 500))
  }
}
