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
 * A text in [fixed] (lowercase) gets that vector instead, to stage a case markers cannot.
 *
 * Records every text it embeds.
 */
class FakeEmbedder(
  override val modelId: String = "fake-model",
  private val fixed: Map<String, FloatArray> = emptyMap(),
) : TextEmbedder {
  val embedded = mutableListOf<String>()

  override suspend fun embed(text: String): FloatArray {
    embedded += text
    val lower = text.lowercase()
    fixed[lower]?.let { return normalized(it) }
    val vector =
      FloatArray(TOPICS.size + 1) { axis ->
        if (axis == TOPICS.size) ELSE_WEIGHT
        else TOPICS[axis].count { it in lower }.toFloat()
      }
    return normalized(vector)
  }

  private fun normalized(vector: FloatArray): FloatArray {
    val norm = sqrt(vector.sumOf { (it * it).toDouble() }).toFloat()
    return FloatArray(vector.size) { vector[it] / norm }
  }

  companion object {
    /** The number of axes: one per topic, then "anything else". */
    const val AXES = 5

    private const val ELSE_WEIGHT = 0.5f

    // Every keyword of the test cards has a marker, with and without diacritics, so none points
    // only along "anything else".
    private val TOPICS =
      listOf(
        // Blackout.
        listOf(
          "elektř", "elektr", "electricity", "proud", "power", "blackout", "lednič", "fridge", "spotřebič",
          "tma", "dark",
        ),
        // Drinking water.
        listOf("vod", "water", "žízeň", "zizen", "thirst"),
        // First aid.
        listOf(
          "omdlel", "dých", "dych", "resuscit", "faint", "breath", "cpr", "nereaguje", "responding",
          "recovery",
        ),
        // Emergency kit.
        listOf("batoh", "backpack", "sbal", "evakua", "zavazadl"),
      )
  }
}
