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

/**
 * How much the phone can do, decided by its RAM: the Assistant with Skills, the Assistant with
 * card search, or Tips only (no Assistant). [id] is how a model's tier is written in the model
 * list.
 */
enum class Tier(val id: String, val minRamGb: Int, val engine: AnswerEngine?) {
  SKILLS("skills", minRamGb = 8, AnswerEngine.SKILLS),
  CARD_SEARCH("card_search", minRamGb = 6, AnswerEngine.CARD_SEARCH),
  TIPS_ONLY("tips_only", minRamGb = 0, engine = null);

  companion object {
    fun fromId(id: String?): Tier? = entries.firstOrNull { it.id == id }
  }
}

/** What Preparation needs to know about the phone. */
data class Device(val ramGb: Int, val freeStorageBytes: Long)

/**
 * A chat model Preparation may download. [downloadBytes] is everything its download fetches, the
 * embedding model included (ADR-0004).
 */
data class PreparationModel(val name: String, val tier: Tier, val downloadBytes: Long)

/** What the single Download button of Preparation does on this phone. */
sealed interface PreparationPlan {
  val tier: Tier
  val model: PreparationModel?

  /** Download [model]. [missingBytes] is the storage the Citizen must free first; 0 if none. */
  data class Download(override val model: PreparationModel, val missingBytes: Long) :
    PreparationPlan {
    override val tier: Tier
      get() = model.tier
  }

  /** The phone is too weak for the Assistant: it shows Tips only, and downloads nothing. */
  data object TipsOnly : PreparationPlan {
    override val tier = Tier.TIPS_ONLY
    override val model: PreparationModel? = null
  }
}

/** Free storage left to the phone after a download, so it does not fill up completely. */
const val SPACE_RESERVE_BYTES = 512L shl 20

/** How many bytes must be freed before [downloadBytes] can be downloaded; 0 if it fits. */
fun missingSpace(downloadBytes: Long, freeBytes: Long): Long =
  (downloadBytes + SPACE_RESERVE_BYTES - freeBytes).coerceAtLeast(0L)

/**
 * The phone's RAM in whole gigabytes, as sold. Android reports a little less in total than the
 * phone has, so the total is rounded up; [advertisedBytes] (Android 14+, else 0) is used if known.
 */
fun ramGigabytes(totalBytes: Long, advertisedBytes: Long): Int {
  val bytes = if (advertisedBytes > 0) advertisedBytes else totalBytes
  return ((bytes + GIB - 1) / GIB).toInt()
}

private const val GIB = 1L shl 30

/**
 * Picks what Preparation downloads: the model of the strongest tier the phone's RAM allows that
 * fits in its free storage. If none fits, the strongest allowed model, with the space to free.
 * Without a model the RAM allows, the phone gets Tips only.
 */
fun planPreparation(device: Device, models: List<PreparationModel>): PreparationPlan {
  val allowed =
    Tier.entries
      .filter { it.engine != null && device.ramGb >= it.minRamGb }
      .mapNotNull { tier -> models.firstOrNull { it.tier == tier } }
  if (allowed.isEmpty()) return PreparationPlan.TipsOnly
  val fitting =
    allowed.firstOrNull { missingSpace(it.downloadBytes, device.freeStorageBytes) == 0L }
  val model = fitting ?: allowed.first()
  return PreparationPlan.Download(
    model = model,
    missingBytes = missingSpace(model.downloadBytes, device.freeStorageBytes),
  )
}
