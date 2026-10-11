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

import java.io.File
import java.time.LocalDate
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Seam A: the app core against the shared fixtures in `contract/fixtures`. */
class SnapshotLoadingTest {
  @Test
  fun minimalFixtureLoads() {
    val kb = loaded("valid/minimal.json")

    assertEquals(SnapshotKind.DRAFT, kb.kind)
    assertEquals(null, kb.releaseNumber)
    assertEquals(listOf("en"), kb.languages)
    assertEquals(listOf("water"), kb.cards.map { it.id })
    assertEquals("Drinking water", kb.cards.single().versions.getValue("en").title)
  }

  @Test
  fun fullFixtureLoadsEverySection() {
    val kb = loaded("valid/full.json")

    assertEquals(SnapshotKind.RELEASE, kb.kind)
    assertEquals(3, kb.releaseNumber)
    assertEquals(
      "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      kb.hash,
    )
    assertEquals(listOf("cs", "en", "uk"), kb.languages)
    assertEquals("en", kb.fallbackLanguage)
    assertEquals("Odeslat", kb.appTexts.getValue("chat.send").getValue("cs"))

    val firstAid = kb.cards.first { it.id == "first-aid" }
    assertEquals(listOf("Health", "First aid"), firstAid.folder)
    assertEquals("## Steps\n\n1. Call **155**.", firstAid.versions.getValue("en").body)
    assertEquals(listOf("first aid", "injury"), firstAid.versions.getValue("en").keywords)
    assertEquals(listOf("Recovery position"), kb.imagesOf(firstAid).map { it.descriptions["en"] })

    assertEquals(listOf("emergency-kit"), kb.tips.map { it.id })

    assertEquals(
      listOf(
        Source(
          mapOf(
            "cs" to "Příručka první pomoci, ČČK",
            "en" to "First aid handbook, Czech Red Cross",
          ),
          "https://www.cervenykriz.eu/",
        ),
        Source(mapOf("cs" to "Kurz první pomoci, 2025"), url = null),
      ),
      firstAid.sources,
    )
    assertEquals(LocalDate.of(2026, 3, 14), firstAid.verifiedOn)
    val kit = kb.cards.first { it.id == "emergency-kit" }
    assertEquals(null, kit.verifiedOn)
    assertEquals(listOf(null), kit.sources.map { it.url })

    assertEquals(listOf("limited-mobility", "small-children"), kb.needs.map { it.id })
    val mobility = kb.needs.first()
    assertEquals("Limited mobility", mobility.names.getValue("en"))
    assertEquals(
      "I am 80\nI walk with a stick\nI had a hip operation",
      mobility.descriptions.getValue("en"),
    )
    assertEquals(emptyMap<Language, String>(), kb.needs[1].descriptions)
    assertEquals(
      "Když nemůžeš pokleknout, volej **155** a řiď se dispečerem.",
      firstAid.versions.getValue("cs").needTexts.getValue("limited-mobility"),
    )
    assertEquals(emptyMap<String, String>(), firstAid.versions.getValue("en").needTexts)
  }

  @Test
  fun minimalFixtureHasNoSourcesNeedsOrVerifiedOn() {
    val kb = loaded("valid/minimal.json")

    assertEquals(emptyList<Need>(), kb.needs)
    val water = kb.cards.single()
    assertEquals(emptyList<Source>(), water.sources)
    assertEquals(null, water.verifiedOn)
  }

  @Test
  fun everyValidFixtureLoads() {
    for (fixture in fixturesIn("valid")) loaded("valid/$fixture")
  }

  @Test
  fun everyBrokenFixtureIsRejectedWithAClearError() {
    assertEquals(
      "every broken fixture needs an expected error",
      fixturesIn("invalid").toSet(),
      expectedErrors.keys,
    )
    for ((fixture, expected) in expectedErrors) {
      val errors = rejected("invalid/$fixture")
      assertTrue(
        "$fixture: expected an error containing \"$expected\", got $errors",
        errors.any { expected in it },
      )
    }
  }

  @Test
  fun reportsEveryProblemNotJustTheFirst() {
    val errors = rejected("invalid/no-languages.json")

    assertTrue(errors.toString(), errors.any { it.startsWith("languages:") })
    assertTrue(errors.toString(), errors.any { it.startsWith("fallbackLanguage:") })
    assertTrue(errors.toString(), errors.any { it.startsWith("cards[0].versions.en:") })
  }

  /** Broken fixture → part of the error it must get; the Studio's tests check the same file. */
  private val expectedErrors: Map<String, String> =
    Json.decodeFromString(fixtureText("expected-errors.json"))

  private fun fixturesIn(dir: String): List<String> =
    File(contractDir, "fixtures/$dir").list()!!.filter { it.endsWith(".json") }.sorted()

  private fun loaded(fixture: String): KnowledgeBase =
    when (val result = loadSnapshot(fixtureText(fixture))) {
      is SnapshotResult.Loaded -> result.knowledgeBase
      is SnapshotResult.Rejected -> fail("$fixture rejected: ${result.errors}") as Nothing
    }

  private fun rejected(fixture: String): List<String> =
    when (val result = loadSnapshot(fixtureText(fixture))) {
      is SnapshotResult.Loaded -> fail("$fixture loaded, but it is broken") as Nothing
      is SnapshotResult.Rejected -> result.errors
    }
}

internal val contractDir = File(System.getProperty("contractDir"))

internal fun fixtureText(path: String): String = File(contractDir, "fixtures/$path").readText()
