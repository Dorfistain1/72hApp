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

import cz.app72h.asistent.core.CardSearch
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.loadSnapshot
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

/** The demo questions find the bundled sample cards, so the chat can be tried on a phone. */
class SampleCardSearchTest {
  private val search =
    CardSearch(
      (loadSnapshot(File("src/main/assets/$BUNDLED_SNAPSHOT_ASSET").readText())
          as SnapshotResult.Loaded)
        .knowledgeBase
    )

  private fun topCard(question: String) = search.search(question).firstOrNull()?.card?.id

  @Test
  fun czechQuestionsFindTheirCard() {
    assertEquals("sample-blackout", topCard("Nejde proud, co mám dělat?"))
    assertEquals("sample-drinking-water", topCard("Jak poznám, jestli je voda pitná?"))
    assertEquals("sample-first-aid", topCard("Kamarád omdlel a nereaguje"))
    assertEquals("sample-emergency-kit", topCard("Co si mám sbalit do evakuačního batohu?"))
  }

  @Test
  fun englishQuestionsFindTheirCard() {
    assertEquals("sample-blackout", topCard("There is a power cut, what now?"))
    assertEquals("sample-drinking-water", topCard("How much water do we need?"))
    assertEquals("sample-first-aid", topCard("Someone is not breathing"))
    assertEquals("sample-emergency-kit", topCard("What should I pack in a go bag?"))
  }

  @Test
  fun anOffTopicQuestionFindsNoCard() {
    assertEquals(null, topCard("Kdo vyhrál mistrovství světa ve fotbale?"))
    assertEquals(null, topCard("Jak upect chleba?"))
    assertEquals(null, topCard("Jak upéct chleba?"))
    // "bez" (without) alone must not find the blackout card's "bez elektřiny".
    assertEquals(null, topCard("Jak rozdělat oheň bez zapalovače?"))
    // "make" alone must not find the blackout card's "make calls only when necessary".
    assertEquals(null, topCard("how do i make a bread"))
    assertEquals(null, topCard("I want to know how to make a cake"))
  }

  @Test
  fun aFollowUpFindsNoCardOfItsOwn() {
    // The first-aid card says "a dál hlídej dýchání"; a follow-up must still continue the topic
    // of the last answer instead of jumping to it.
    for (question in listOf("a co dál", "A co dále?", "A pak?", "Proč?", "Co ještě?", "And then?", "What next?", "Why?")) {
      assertEquals(question, null, topCard(question))
    }
  }
}
