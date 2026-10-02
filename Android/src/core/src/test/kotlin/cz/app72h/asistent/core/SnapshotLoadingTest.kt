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

  private val expectedErrors =
    mapOf(
      "not-json.json" to "snapshot: not valid JSON",
      "unsupported-format-version.json" to "formatVersion: expected 1, found 2",
      "missing-cards.json" to "cards: missing",
      "unknown-kind.json" to "kind: must be \"draft\" or \"release\", found \"published\"",
      "release-without-number.json" to "releaseNumber: missing for a Release",
      "draft-with-number.json" to "releaseNumber: a Draft has no number",
      "malformed-hash.json" to "hash: must be \"sha256:\"",
      "no-languages.json" to "languages: must list at least one language",
      "fallback-not-in-languages.json" to "fallbackLanguage: \"de\" is not in languages",
      "duplicate-card-id.json" to "cards[1].id: \"water\" is used by another card",
      "card-id-with-path.json" to "cards[0].id: \"../water\" must be lowercase letters",
      "card-without-versions.json" to "cards[0].versions: must exist in at least one language",
      "card-version-in-unknown-language.json" to
        "cards[0].versions.de: language \"de\" is not in languages",
      "blank-card-title.json" to "cards[0].versions.en.title: must not be empty",
      "card-missing-body.json" to "cards[0].versions.en.body: missing",
      "unknown-image-reference.json" to "cards[0].images[0]: no image with id \"cpr\" in images",
      "image-without-http-url.json" to "images[0].url: \"file:///sdcard/cpr.png\" is not an http(s) URL",
      "bad-language-code.json" to "languages[1]: \"Czech\" is not a language code",
      "negative-release-number.json" to "releaseNumber: must not be negative",
      "duplicate-image-id.json" to "images[1].id: \"cpr\" is used by another image",
      "bad-image-sha256.json" to "images[0].sha256: must be 64 lowercase hex digits",
      "app-text-in-unknown-language.json" to
        "appTexts.chat.send.de: language \"de\" is not in languages",
      "blank-assistant-instructions.json" to "assistantInstructions.en: must not be empty",
      "misspelt-field.json" to "cards[0].versions.en.keyword: unknown field",
      "wrong-type.json" to "cards[0].isTip: must be true or false",
    )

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
