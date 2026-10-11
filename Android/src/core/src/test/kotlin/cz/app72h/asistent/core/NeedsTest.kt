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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Needs (ADR-0005): matching the profile, ticking rules, and Need texts in the prompt. */
class NeedsTest {
  private val mobility =
    Need(
      id = "limited-mobility",
      names = mapOf("cs" to "Omezená pohyblivost", "en" to "Limited mobility"),
      descriptions = mapOf("cs" to "je mi 80\nchodím o holi", "en" to "I use a wheelchair"),
    )
  private val children =
    Need(
      id = "small-children",
      names = mapOf("cs" to "Malé děti", "en" to "Small children"),
      descriptions = mapOf("cs" to "mám malé dítě"),
    )
  private val mobilityText = "Požádej souseda, ať ti vodu donese."
  private val childrenText = "Dítěti připrav převařenou vodu."

  private val water =
    card(
      id = "water",
      versions =
        mapOf(
          "cs" to
            CardVersion(
              title = "Pitná voda",
              body = "Počítej se 2 litry vody na osobu a den.",
              keywords = listOf("žízeň"),
              needTexts = mapOf("limited-mobility" to mobilityText, "small-children" to childrenText),
            ),
          "en" to
            CardVersion(
              title = "Drinking water",
              body = "Plan for 2 litres of water per person per day.",
              keywords = listOf("thirst"),
              needTexts = mapOf("limited-mobility" to "Ask a neighbour to bring you water."),
            ),
        ),
    )
  private val knowledgeBase =
    testKnowledgeBase(cards = listOf(water)).copy(needs = listOf(mobility, children))

  // Matching.

  /**
   * An embedder for matching: the first of [near] points along one axis, the other [near] texts
   * are [similarity] close to it, and every other text gets an axis of its own, far from all.
   */
  private class NearEmbedder(vararg near: String, private val similarity: Float = 0.95f) :
    TextEmbedder {
    override val modelId = "near"
    val embedded = mutableListOf<String>()
    private val first = near.firstOrNull()?.lowercase()
    private val close = near.drop(1).map { it.lowercase() }.toSet()
    private val axes = mutableMapOf<String, Int>()

    override suspend fun embed(text: String): FloatArray {
      embedded += text
      val lower = text.lowercase()
      val vector = FloatArray(SIZE)
      when (lower) {
        first -> vector[0] = 1f
        in close -> {
          vector[0] = similarity
          vector[SIZE - 1] = kotlin.math.sqrt(1 - similarity * similarity)
        }
        else -> vector[axes.getOrPut(lower) { axes.size + 1 }] = 1f
      }
      return vector
    }

    private companion object {
      const val SIZE = 64
    }
  }

  private fun embedder(vararg near: String, similarity: Float = 0.95f) =
    NearEmbedder(*near, similarity = similarity)

  private fun match(embedder: TextEmbedder, profile: String, threshold: Double = 0.9) =
    runSuspend { NeedMatcher(embedder, threshold).match(profile, knowledgeBase.needs) }

  @Test
  fun aProfileMatchesANeedByItsClosestExampleProfile() {
    // Only one of the Need's example profiles is close; the best one counts.
    val matched = match(embedder("chodím o holi", "chodím o holi a bydlím sama"), "chodím o holi a bydlím sama")

    assertEquals(setOf("limited-mobility"), matched)
  }

  @Test
  fun everyLanguageOfTheDescriptionIsAnExampleProfile() {
    val matched = match(embedder("I use a wheelchair", "Jezdím na vozíku"), "Jezdím na vozíku")

    assertEquals(setOf("limited-mobility"), matched)
  }

  @Test
  fun eachSentenceOfTheProfileIsComparedOnItsOwn() {
    // "Je mi 80" is close to an example only on its own, not inside the whole profile.
    val matched = match(embedder("je mi 80"), "Učila jsem na gymnáziu. Je mi 80.")

    assertEquals(setOf("limited-mobility"), matched)
  }

  @Test
  fun belowTheThresholdNothingMatches() {
    val matched =
      match(embedder("chodím o holi", "chodím pomalu", similarity = 0.85f), "chodím pomalu")

    assertEquals(emptySet<String>(), matched)
  }

  @Test
  fun aProfileUnlikeEveryExampleMatchesNothing() {
    assertEquals(emptySet<String>(), match(embedder("chodím o holi"), "Jsem učitelka."))
  }

  @Test
  fun anEmptyProfileIsNotEmbedded() {
    val embedder = embedder()

    assertEquals(emptySet<String>(), match(embedder, "   "))
    assertEquals(emptyList<String>(), embedder.embedded)
  }

  @Test
  fun exampleProfilesAreEmbeddedOnceForSeveralMatches() {
    val embedder = embedder()
    val matcher = NeedMatcher(embedder)
    runSuspend {
      matcher.match("Jsem učitelka.", knowledgeBase.needs)
      matcher.match("Jsem učitel.", knowledgeBase.needs)
    }

    assertEquals(1, embedder.embedded.count { it == "chodím o holi" })
  }

  @Test
  fun exampleProfilesOfNeedsNoLongerMatchedAreForgotten() {
    // After a Sync changed the Needs, the old examples' vectors are not kept.
    val embedder = embedder()
    val matcher = NeedMatcher(embedder)
    runSuspend {
      matcher.match("Jsem učitelka.", listOf(mobility))
      matcher.match("Jsem učitelka.", listOf(children))
      matcher.match("Jsem učitelka.", listOf(mobility))
    }

    assertEquals(2, embedder.embedded.count { it == "chodím o holi" })
  }

  @Test
  fun theDefaultThresholdIsTheNamedConstant() {
    val atThreshold = NEED_MATCH_THRESHOLD.toFloat() + 0.001f
    val below = NEED_MATCH_THRESHOLD.toFloat() - 0.001f
    val close = embedder("chodím o holi", "o holi", similarity = atThreshold)
    val far = embedder("chodím o holi", "o holi", similarity = below)

    assertEquals(setOf("limited-mobility"), runSuspend { NeedMatcher(close).match("o holi", knowledgeBase.needs) })
    assertEquals(emptySet<String>(), runSuspend { NeedMatcher(far).match("o holi", knowledgeBase.needs) })
  }

  // Ticking rules.

  private val profile = CitizenProfile(text = "Je mi 80.", enabled = true)

  private val all = setOf("limited-mobility", "small-children")

  private fun toMatch(profile: CitizenProfile, kb: KnowledgeBase = knowledgeBase) =
    profile.needsToMatch(kb).map { it.id }.toSet()

  @Test
  fun matchingTicksMatchedNeedsAndNeverUnticks() {
    val ticked = profile.copy(needIds = setOf("small-children"))

    val matched = ticked.withMatchedNeeds(setOf("limited-mobility"), all)

    assertEquals(setOf("small-children", "limited-mobility"), matched.needIds)
    assertEquals(setOf("small-children"), ticked.withMatchedNeeds(emptySet(), all).needIds)
  }

  @Test
  fun aProfileIsMatchedOnceUntilItsTextChanges() {
    assertEquals(all, toMatch(profile))

    val matched = profile.withMatchedNeeds(setOf("limited-mobility"), all)
    assertEquals(emptySet<String>(), toMatch(matched))

    // So a Need the Citizen unticked is not ticked again by matching the same text.
    val unticked = matched.withNeed("limited-mobility", ticked = false)
    assertEquals(emptySet<String>(), toMatch(unticked))
    assertEquals(all, toMatch(unticked.edited("Je mi 80. Mám malé dítě.")))
  }

  @Test
  fun tidyingTheTextUpIsNotANewText() {
    val matched = profile.withMatchedNeeds(emptySet(), all)

    assertEquals(emptySet<String>(), toMatch(matched.edited("je mi 80  ")))
    assertEquals(emptySet<String>(), toMatch(matched.edited("Je mi, 80!")))
    assertEquals(all, toMatch(matched.edited("Je mi 81.")))
  }

  @Test
  fun aNeedNewToTheKnowledgeBaseIsMatchedAgainstTheSameText() {
    // Matched while the Knowledge Base had only the mobility Need; the Citizen unticked it.
    val matched =
      profile
        .withMatchedNeeds(setOf("limited-mobility"), setOf("limited-mobility"))
        .withNeed("limited-mobility", ticked = false)

    // Only the new Need is matched, so the unticked one stays unticked.
    assertEquals(setOf("small-children"), toMatch(matched))
    val again = matched.withMatchedNeeds(emptySet(), setOf("small-children"))
    assertEquals(emptySet<String>(), toMatch(again))
    assertEquals(emptySet<String>(), again.needIds)
  }

  @Test
  fun aNeedThatCameBackAfterASyncIsMatchedAgain() {
    val matched = profile.withMatchedNeeds(setOf("limited-mobility"), all)
    val withoutMobility = knowledgeBase.copy(needs = knowledgeBase.needs.filter { it.id != "limited-mobility" })

    val afterSync = matched.keepingNeedsOf(withoutMobility)
    assertEquals(emptySet<String>(), afterSync.needIds)

    // The Need is back: it is new to this text again, so matching may suggest it again.
    assertEquals(setOf("limited-mobility"), toMatch(afterSync))
  }

  @Test
  fun anEmptyProfileNeedsNoMatching() {
    assertEquals(emptySet<String>(), toMatch(CitizenProfile()))
    assertEquals(emptySet<String>(), toMatch(CitizenProfile(text = "  ")))
  }

  @Test
  fun tickingANeedOnAnEmptyProfileSwitchesItOn() {
    assertTrue(CitizenProfile().withNeed("small-children", ticked = true).enabled)
  }

  @Test
  fun tickingANeedOnAProfileSwitchedOffKeepsItOff() {
    val off = profile.copy(enabled = false)

    assertFalse(off.withNeed("small-children", ticked = true).enabled)
  }

  @Test
  fun theSwitchTurnsTheNeedsOffWithTheText() {
    val ticked = profile.withNeed("small-children", ticked = true)

    assertEquals(setOf("small-children"), ticked.promptNeedIds)
    assertEquals(emptySet<String>(), ticked.copy(enabled = false).promptNeedIds)
  }

  @Test
  fun needsWithoutTextStillCount() {
    val onlyNeeds = CitizenProfile().withNeed("small-children", ticked = true)

    assertFalse(onlyNeeds.isEmpty)
    assertEquals(setOf("small-children"), onlyNeeds.promptNeedIds)
  }

  @Test
  fun aNeedGoneFromTheKnowledgeBaseIsDropped() {
    val ticked = profile.copy(needIds = setOf("small-children", "impaired-vision"))

    assertEquals(setOf("small-children"), ticked.keepingNeedsOf(knowledgeBase).needIds)
  }

  // Need texts in the prompt.

  private fun settings(needIds: Set<String>, enabled: Boolean = true, language: Language = "cs") =
    AnswerSettings(language, citizenProfile = CitizenProfile(enabled = enabled, needIds = needIds))

  private fun cardSearchSystem(settings: AnswerSettings): String {
    val llm = FakeLlm(reply = listOf("Pij vodu."))
    runSuspend { cardSearchAssistant(knowledgeBase, llm).answer("Nejde voda", emptyList(), settings) }
    return llm.prompts.single().systemInstruction
  }

  private fun skillInstructions(settings: AnswerSettings): String {
    val llm = FakeSkillLlm(loads = listOf("water"), reply = listOf("Pij vodu."))
    runSuspend { SkillAssistant(knowledgeBase, llm).answer("Nejde voda", emptyList(), settings) }
    return llm.prompts.single().skills.single { it.name == "water" }.instructions
  }

  private fun bothCardContents(settings: AnswerSettings) =
    listOf(cardSearchSystem(settings), skillInstructions(settings))

  @Test
  fun aConfirmedNeedsTextJoinsTheCardLabelledWithTheNeedsName() {
    for (content in bothCardContents(settings(setOf("limited-mobility")))) {
      assertTrue(content, "## Omezená pohyblivost\n\n$mobilityText" in content)
      assertTrue(content, content.indexOf("2 litry") < content.indexOf(mobilityText))
      assertFalse(content, childrenText in content)
    }
  }

  @Test
  fun severalConfirmedNeedsComeInTheKnowledgeBasesOrder() {
    for (content in bothCardContents(settings(setOf("small-children", "limited-mobility")))) {
      assertTrue(content, content.indexOf(mobilityText) < content.indexOf(childrenText))
    }
  }

  @Test
  fun unconfirmedNeedTextsAreNeverSent() {
    val withoutNeeds = bothCardContents(settings(emptySet()))
    for (content in withoutNeeds) {
      assertFalse(content, mobilityText in content)
      assertFalse(content, childrenText in content)
      assertFalse(content, "Omezená pohyblivost" in content)
    }
    // The switch turns them off too.
    assertEquals(withoutNeeds, bothCardContents(settings(setOf("limited-mobility"), enabled = false)))
  }

  @Test
  fun theNeedTextAndNameComeInTheCardVersionsLanguage() {
    for (content in bothCardContents(settings(setOf("limited-mobility", "small-children"), language = "en"))) {
      assertTrue(content, "## Limited mobility\n\nAsk a neighbour to bring you water." in content)
      // The English version has no text for small children.
      assertFalse(content, "Small children" in content)
    }
  }

  @Test
  fun needTextsOfACardForTheTipsReader() {
    val version = knowledgeBase.cardVersion(water, "cs")

    assertEquals(
      listOf(NeedText("Omezená pohyblivost", mobilityText)),
      knowledgeBase.needTexts(version, setOf("limited-mobility")),
    )
    assertEquals(emptyList<NeedText>(), knowledgeBase.needTexts(version, emptySet()))
  }

  @Test
  fun needsDoNotChangeWhichCardsAreFound() {
    // A Need text about thirst would pull the card in, if it were searched.
    val thirsty =
      water.copy(
        versions =
          water.versions.mapValues { (_, v) -> v.copy(needTexts = mapOf("small-children" to "elektřina")) }
      )
    val withNeedText = knowledgeBase.copy(cards = listOf(thirsty, BLACKOUT))
    val plain = knowledgeBase.copy(cards = listOf(water, BLACKOUT))
    fun found(kb: KnowledgeBase) = runSuspend {
      val embedder = FakeEmbedder()
      val search = CardSearch.prepare(kb, embedder, InMemoryEmbeddingStore())
      search.search("Nejde elektřina").map { it.card.id } to embedder.embedded.toSet()
    }

    assertEquals(found(plain), found(withNeedText))
    assertEquals(
      tipsReaderCards(plain, "elektřina", "cs").map { it.id },
      tipsReaderCards(withNeedText, "elektřina", "cs").map { it.id },
    )
  }
}
