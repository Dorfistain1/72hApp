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

import cz.app72h.asistent.core.Flavour
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.NO_INFORMATION_TEXT_KEY
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.loadSnapshot
import cz.app72h.asistent.ui.text.AppText
import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** The APK must always contain a valid sample Knowledge Base with its images and every App Text. */
class BundledKnowledgeBaseTest {
  private val kb: KnowledgeBase =
    // As prod loads it, so a bundled Draft fails here, not on a Citizen's phone.
    when (val result = loadSnapshot(asset(SAMPLE_KNOWLEDGE_BASE.snapshot).readText(), Flavour.PROD)) {
      is SnapshotResult.Loaded -> result.knowledgeBase
      is SnapshotResult.Rejected -> fail("bundled snapshot rejected: ${result.errors}") as Nothing
    }

  @Test
  fun holdsTheSampleCardsInCzechAndEnglish() {
    assertEquals(
      listOf("sample-blackout", "sample-drinking-water", "sample-first-aid", "sample-emergency-kit"),
      kb.cards.map { it.id },
    )
    assertEquals(listOf("cs", "en"), kb.languages)
    for (card in kb.cards) assertEquals(card.id, setOf("cs", "en"), card.versions.keys)
  }

  @Test
  fun everySampleCardIsClearlyMarkedAsASample() {
    for (card in kb.cards) {
      assertTrue(card.id, card.versions.getValue("cs").title.startsWith("[UKÁZKA] "))
      assertTrue(card.id, card.versions.getValue("en").title.startsWith("[SAMPLE] "))
    }
  }

  @Test
  fun everySampleCardHasASourceInCzechAndEnglishAndAVerifiedOnDate() {
    // So the app's Sources and Verified on can be seen before a real Release exists.
    for (card in kb.cards) {
      assertTrue(card.id, card.sources.isNotEmpty())
      for (source in card.sources) assertEquals(card.id, setOf("cs", "en"), source.labels.keys)
      assertTrue(card.id, card.verifiedOn != null)
    }
  }

  @Test
  fun aSampleNeedHasTextsOnTwoCardsInCzechAndEnglish() {
    // So My needs, Need texts in answers and in the card view can be seen before a real Release.
    val need = kb.needs.single()
    assertTrue(need.names.getValue("cs").startsWith("[UKÁZKA] "))
    assertTrue(need.names.getValue("en").startsWith("[SAMPLE] "))
    assertEquals(setOf("cs", "en"), need.descriptions.keys)
    assertEquals(
      listOf("sample-blackout", "sample-emergency-kit"),
      kb.cards.filter { card -> card.versions.values.all { need.id in it.needTexts } }.map { it.id },
    )
  }

  @Test
  fun drinkingWaterAndTheEmergencyKitAreTips() {
    // Two, so the loading screen visibly rotates its Tips.
    assertEquals(listOf("sample-drinking-water", "sample-emergency-kit"), kb.tips.map { it.id })
  }

  @Test
  fun firstAidHasAnImage() {
    val firstAid = kb.cards.single { it.id == "sample-first-aid" }
    assertEquals(listOf("sample-recovery-position"), firstAid.imageIds)
  }

  @Test
  fun everyImageIsBundledWithTheRightContent() {
    for (image in kb.images) {
      val file = asset(SAMPLE_KNOWLEDGE_BASE.image(image.id))
      assertTrue("missing $file", file.isFile)
      assertEquals(image.id, image.sha256, sha256(file.readBytes()))
    }
  }

  @Test
  fun theNoInformationAnswerIsInCzechAndEnglish() {
    // The Assistant's answer while Guesses are off and no card covers the question.
    assertEquals(setOf("cs", "en"), kb.appTexts.getValue(NO_INFORMATION_TEXT_KEY).keys)
  }

  @Test
  fun everyAppTextTheAppShowsIsInCzechAndEnglish() {
    for (text in AppText.entries) {
      assertEquals(text.key, setOf("cs", "en"), kb.appTexts[text.key]?.keys)
    }
  }

  @Test
  fun appTextsUseNamedPlaceholdersOnly() {
    // Android's %1${'$'}s would show as written: App Texts are filled in by name, e.g. {title}.
    for ((key, versions) in kb.appTexts) {
      for ((language, text) in versions) {
        assertTrue("$key ($language): $text", !Regex("%[0-9.$]*[sdf]").containsMatchIn(text))
      }
    }
  }

  @Test
  fun everyLanguageOfAnAppTextHasTheSamePlaceholders() {
    // The app fills placeholders by name; a renamed one would show as written.
    val placeholder = Regex("""\{\w+\}""")
    for ((key, versions) in kb.appTexts) {
      val names = versions.values.map { placeholder.findAll(it).map { m -> m.value }.toSet() }
      assertEquals(key, 1, names.toSet().size)
    }
  }

  private fun asset(path: String) = File("src/main/assets/$path")

  private fun sha256(bytes: ByteArray) =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
}
