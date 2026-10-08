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

/** A number to call in an emergency, with the key of the App Text that says what it is for. */
data class EmergencyNumber(val number: String, val textKey: String)

/**
 * The Czech emergency numbers, shown on their own screen without the Assistant, so they are always
 * there and always right.
 */
val EMERGENCY_NUMBERS: List<EmergencyNumber> =
  listOf("112", "150", "155", "158").map { EmergencyNumber(it, "emergency.n$it") }
