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

class BatteryTest {
  @Test
  fun lowAndNotChargingWarnsWithThePercentage() {
    assertEquals(15, lowBatteryPercent(level = 15, scale = 100, charging = false))
  }

  @Test
  fun theLevelIsReadAgainstItsScale() {
    assertEquals(20, lowBatteryPercent(level = 40, scale = 200, charging = false))
  }

  @Test
  fun aboveTheThresholdDoesNotWarn() {
    assertNull(lowBatteryPercent(level = 21, scale = 100, charging = false))
  }

  @Test
  fun chargingDoesNotWarn() {
    assertNull(lowBatteryPercent(level = 5, scale = 100, charging = true))
  }

  @Test
  fun anUnknownLevelDoesNotWarn() {
    assertNull(lowBatteryPercent(level = -1, scale = 100, charging = false))
    assertNull(lowBatteryPercent(level = 10, scale = 0, charging = false))
  }
}
