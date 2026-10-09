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

import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.loadSnapshot
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The card-search question set (issue #20) stays usable as the benchmark for the embedding engine:
 * every expected card is a bundled sample card, and every kind of question is covered.
 */
class CardSearchQuestionSetTest {
  private class Question(val question: String, val expectedCard: String?, val kinds: List<String>)

  private val questions =
    Json.parseToJsonElement(File("src/androidTest/assets/$CARD_SEARCH_QUESTIONS").readText())
      .jsonObject
      .getValue("questions")
      .jsonArray
      .map { element ->
        val entry = element.jsonObject
        Question(
          question = entry.getValue("question").jsonPrimitive.content,
          expectedCard =
            entry.getValue("expectedCard").takeIf { it != JsonNull }?.jsonPrimitive?.content,
          kinds = entry.getValue("kinds").jsonArray.map { it.jsonPrimitive.content },
        )
      }

  private val sampleCardIds =
    (loadSnapshot(File("src/main/assets/${SAMPLE_KNOWLEDGE_BASE.snapshot}").readText())
        as SnapshotResult.Loaded)
      .knowledgeBase
      .cards
      .map { it.id }

  @Test
  fun hasAtLeastThirtyDistinctQuestions() {
    assertTrue(questions.size >= 30)
    assertEquals(questions.size, questions.map { it.question }.distinct().size)
  }

  @Test
  fun everyExpectedCardIsABundledSampleCard() {
    for (question in questions) {
      val expected = question.expectedCard ?: continue
      assertTrue(question.question, expected in sampleCardIds)
    }
  }

  @Test
  fun everySampleCardIsExpectedInCzechAndEnglish() {
    for (id in sampleCardIds) {
      for (kind in listOf("czech", "english")) {
        assertTrue("$id $kind", questions.any { it.expectedCard == id && kind in it.kinds })
      }
    }
  }

  @Test
  fun everyKindOfQuestionIsCovered() {
    val kinds = questions.flatMap { it.kinds }.toSet()
    assertEquals(KINDS, kinds)
  }

  @Test
  fun offTopicQuestionsAndFollowUpsExpectNoCard() {
    for (question in questions.filter { "off-topic" in it.kinds || "follow-up" in it.kinds }) {
      assertEquals(question.question, null, question.expectedCard)
    }
  }

  @Test
  fun includesTheQuestionsThatMisfiredOnThePhone() {
    val misfired = questions.filter { "misfired" in it.kinds }.map { it.question }
    for (question in listOf("Jak rozdělat oheň bez zapalovače?", "a co dál", "how do i make a bread")) {
      assertTrue(question, question in misfired)
    }
  }

  private companion object {
    const val CARD_SEARCH_QUESTIONS = "card-search-questions.json"
    val KINDS =
      setOf(
        "czech", "english", "colloquial", "no-diacritics", "off-topic", "follow-up", "misfired",
        "short",
      )
  }
}
