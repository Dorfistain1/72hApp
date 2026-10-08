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

class EmergencyNumbersTest {
  @Test
  fun theFourCzechEmergencyNumbersInOrder() {
    assertEquals(listOf("112", "150", "155", "158"), EMERGENCY_NUMBERS.map { it.number })
  }

  @Test
  fun eachNumberHasItsOwnAppText() {
    assertEquals(
      listOf("emergency.n112", "emergency.n150", "emergency.n155", "emergency.n158"),
      EMERGENCY_NUMBERS.map { it.textKey },
    )
  }
}
