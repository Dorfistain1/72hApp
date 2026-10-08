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

import cz.app72h.asistent.core.Device
import cz.app72h.asistent.core.PreparationPlan
import cz.app72h.asistent.core.Tier
import cz.app72h.asistent.core.planPreparation
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The model list ships inside the APK, so it must be valid and login-free on its own. */
class BundledModelAllowlistTest {
  private val models =
    parseModelAllowlist(File("src/main/assets/$BUNDLED_MODEL_ALLOWLIST_ASSET").readText())
      .models
      .map { it.toModel() }

  @Test
  fun offersGemma4AndQwen() {
    assertEquals(listOf("Gemma-4-E2B-it", "Qwen2.5-1.5B-Instruct"), models.map { it.name })
  }

  @Test
  fun downloadsAreDirectHuggingFaceUrlsPinnedToACommit() {
    for (model in models) {
      val url = model.downloadInfo.url
      assertTrue(url, url.startsWith("https://huggingface.co/litert-community/"))
      assertTrue(url, url.contains("/resolve/${model.downloadInfo.version}/"))
    }
  }

  @Test
  fun everyModelDefaultsToCpu() {
    for (model in models) {
      val accelerator = model.configs.single { it.key == ConfigKeys.ACCELERATOR }
      assertEquals(model.name, Accelerator.CPU.label, accelerator.defaultValue)
    }
  }

  @Test
  fun everyModelComesWithTheEmbeddingModelPinnedToACommit() {
    // Card search needs it (ADR-0004); it is downloaded together with the chat model.
    for (model in models) {
      val file = model.downloadInfo.extraDataFiles.single()
      assertEquals(model.name, EMBEDDING_MODEL_FILE, file.downloadFileName)
      assertTrue(
        file.url,
        file.url.startsWith(
          "https://huggingface.co/litert-community/granite-embedding-311m-multilingual-r2/resolve/"
        ),
      )
      assertTrue(file.url, Regex("/resolve/[0-9a-f]{40}/").containsMatchIn(file.url))
      assertTrue(file.url, file.sizeInBytes > 0)
      // The chat downloads it, and fetches it for a chat model downloaded without it.
      assertTrue(model.name, model.downloadInfo.hasOptionalComponents(BuiltInTaskId.LLM_CHAT))
    }
  }

  @Test
  fun everyModelIsOfferedForChat() {
    for (model in models) {
      assertTrue(model.name, model.llmProfile != null)
    }
  }

  @Test
  fun gemmaServesTheSkillsTierAndQwenTheCardSearchTier() {
    assertEquals(
      mapOf("Gemma-4-E2B-it" to Tier.SKILLS, "Qwen2.5-1.5B-Instruct" to Tier.CARD_SEARCH),
      models.associate { it.name to it.tier },
    )
  }

  @Test
  fun preparationPicksTheModelOfThePhonesTier() {
    val candidates = models.mapNotNull { it.preparationModel() }
    fun modelFor(ramGb: Int) =
      planPreparation(Device(ramGb = ramGb, freeStorageBytes = Long.MAX_VALUE / 2), candidates)
        .model
        ?.name

    assertEquals("Gemma-4-E2B-it", modelFor(8))
    assertEquals("Qwen2.5-1.5B-Instruct", modelFor(6))
    assertEquals(null, modelFor(4))
  }

  @Test
  fun theDownloadSizeIncludesTheEmbeddingModel() {
    for (model in models) {
      val embedding = model.downloadInfo.extraDataFiles.single().sizeInBytes
      assertEquals(
        model.name,
        model.downloadInfo.sizeInBytes + embedding,
        model.preparationModel()!!.downloadBytes,
      )
    }
  }

  @Test
  fun aWeakPhoneIsPlannedForTipsOnly() {
    val candidates = models.mapNotNull { it.preparationModel() }

    assertEquals(
      PreparationPlan.TipsOnly,
      planPreparation(Device(ramGb = 4, freeStorageBytes = Long.MAX_VALUE / 2), candidates),
    )
  }
}
