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

import kotlin.math.sqrt

/**
 * An embedding model with fixed vectors: one axis per topic of the test cards, plus an "anything
 * else" axis every text has a little of. A text points along each topic whose marker words it
 * contains, so "Nejde elektřina" and the blackout card point the same way, while "Jak upéct
 * chleba?" points only along "anything else", like the off-topic anchors.
 *
 * Records every text it embeds.
 */
class FakeEmbedder(override val modelId: String = "fake-model") : TextEmbedder {
  val embedded = mutableListOf<String>()

  override suspend fun embed(text: String): FloatArray {
    embedded += text
    val lower = text.lowercase()
    val vector =
      FloatArray(TOPICS.size + 1) { axis ->
        if (axis == TOPICS.size) ELSE_WEIGHT
        else TOPICS[axis].count { it in lower }.toFloat()
      }
    val norm = sqrt(vector.sumOf { (it * it).toDouble() }).toFloat()
    return FloatArray(vector.size) { vector[it] / norm }
  }

  private companion object {
    const val ELSE_WEIGHT = 0.5f

    val TOPICS =
      listOf(
        // Blackout.
        listOf("elektř", "proud", "power", "blackout", "lednič", "fridge", "spotřebič"),
        // Drinking water.
        listOf("vod", "water", "žízeň", "thirst"),
        // First aid.
        listOf("omdlel", "dých", "resuscit", "faint", "breath", "cpr", "nereaguje", "recovery"),
        // Emergency kit.
        listOf("batoh", "backpack", "sbal", "evakua", "zavazadl"),
      )
  }
}
