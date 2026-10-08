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

/** At or below this charge, and not charging, the Citizen is warned to save battery. */
const val LOW_BATTERY_PERCENT = 20

/**
 * The battery charge in percent when it is low enough to warn the Citizen, otherwise null.
 * [level] and [scale] are as Android reports them; an unknown level never warns.
 */
fun lowBatteryPercent(level: Int, scale: Int, charging: Boolean): Int? {
  if (charging || level < 0 || scale <= 0) return null
  val percent = level * 100 / scale
  return percent.takeIf { it <= LOW_BATTERY_PERCENT }
}
