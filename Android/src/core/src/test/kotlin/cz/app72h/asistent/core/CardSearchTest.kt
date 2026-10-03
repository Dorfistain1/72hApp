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
import org.junit.Test

/** Card search by meaning: which Knowledge Cards a Citizen's question finds. */
class CardSearchTest {
  private val embedder = FakeEmbedder()
  private val search = prepare()

  private fun prepare(
    knowledgeBase: KnowledgeBase = testKnowledgeBase(),
    embedder: TextEmbedder = this.embedder,
    store: EmbeddingStore = InMemoryEmbeddingStore(),
  ) = runSuspend { CardSearch.prepare(knowledgeBase, embedder, store) }

  private fun found(question: String, search: CardSearch = this.search) =
    runSuspend { search.search(question) }.map { it.card.id }

  @Test
  fun aQuestionFindsTheCardClosestInMeaning() {
    assertEquals("blackout", found("Nejde mi elektřina, co mám dělat?").first())
    assertEquals("blackout", found("We have a power cut").first())
    assertEquals("first-aid", found("Soused omdlel").first())
    assertEquals("water", found("Where do I get drinking water?").first())
  }

  @Test
  fun aQuestionCloserToAnOffTopicAnchorThanToAnyCardFindsNothing() {
    assertEquals(emptyList<String>(), found("Jak upéct chleba?"))
    assertEquals(emptyList<String>(), found("What is the capital of France?"))
  }

  @Test
  fun aShortQuestionNoSectionMatchesFindsTheCardByAKeyword() {
    // "Omdlel" alone is far from the first-aid sections and close to the off-topic anchors, as
    // short questions are with the real model (#21), but it is one of the card's keywords.
    val shortFainted = FloatArray(FakeEmbedder.AXES) { if (it == 2) 0.2f else if (it == 4) 1f else 0f }
    val embedder = FakeEmbedder(fixed = mapOf("omdlel" to shortFainted, "omdlel?" to shortFainted))
    val search = prepare(embedder = embedder)

    assertEquals(listOf("first-aid"), found("Omdlel?", search))
  }

  @Test
  fun aKeywordIsAlsoMatchedWithoutItsDiacritics() {
    val shortFainted = FloatArray(FakeEmbedder.AXES) { if (it == 2) 0.2f else if (it == 4) 1f else 0f }
    val embedder = FakeEmbedder(fixed = mapOf("nedycha" to shortFainted, "nedycha?" to shortFainted))
    val search = prepare(embedder = embedder)

    assertEquals(listOf("first-aid"), found("Nedycha?", search))
  }

  @Test
  fun aKeywordMatchesOnlyAQuestionThatSaysAlmostTheSame() {
    // Close to the keyword "omdlel", but not close enough to count.
    val shortFainted = FloatArray(FakeEmbedder.AXES) { if (it == 2) 0.2f else if (it == 4) 1f else 0f }
    // Cosine 0.86 to the keyword, and far from every section.
    val nearby =
      FloatArray(FakeEmbedder.AXES) { if (it == 0) 0.6f else if (it == 2) 0.2f else if (it == 4) 1f else 0f }
    val embedder = FakeEmbedder(fixed = mapOf("omdlel" to shortFainted, "omdlí?" to nearby))
    val search = prepare(embedder = embedder)

    assertEquals(emptyList<String>(), found("Omdlí?", search))
  }

  @Test
  fun everyLanguageVersionIsEmbeddedWithItsTitleKeywordsAndBody() {
    for (version in BLACKOUT.versions.values) {
      val text = embedder.embedded.single { version.body in it }
      assertTrue(text, version.title in text)
      for (keyword in version.keywords) assertTrue(text, keyword in text)
    }
  }

  @Test
  fun aCardScoresAsItsBestSection() {
    // The water card's second section is about the fridge, which is the blackout topic.
    val water =
      card(
        id = "water",
        versions =
          mapOf(
            "cs" to
              CardVersion(
                title = "Voda doma",
                body = "## Zásoba\n\nMěj doma vodu.\n\n## Chlazení\n\nLednička bez proudu.",
                keywords = emptyList(),
              )
          ),
      )
    val search = prepare(testKnowledgeBase(listOf(water)))

    assertEquals(listOf("water"), found("Lednička nechladí", search))
    val texts = embedder.embedded.filter { it.startsWith("Voda doma") }
    assertEquals(2, texts.size)
    assertTrue(texts[0], "Měj doma vodu." in texts[0] && "Lednička" !in texts[0])
    assertTrue(texts[1], "## Chlazení" in texts[1] && "Lednička bez proudu." in texts[1])
  }

  @Test
  fun aBodyTooLongForTheModelIsSplitIntoPiecesThatFit() {
    val paragraph = "Vypni spotřebiče a nech zapnuté jedno světlo. ".repeat(10).trim()
    val long =
      card(
        id = "long",
        versions =
          mapOf(
            "cs" to
              CardVersion(
                title = "Dlouhá karta",
                body = List(10) { "Odstavec $it. $paragraph" }.joinToString("\n\n"),
                keywords = emptyList(),
              )
          ),
      )

    prepare(testKnowledgeBase(listOf(long)))

    val texts = embedder.embedded.filter { it.startsWith("Dlouhá karta") }
    assertTrue(texts.size > 1)
    for (text in texts) assertTrue(text, text.length <= MAX_TEXT_CHARS)
    // Nothing is lost: 10 paragraphs of 10 sentences.
    assertEquals(100, texts.sumOf { Regex("Vypni spotřebiče").findAll(it).count() })
  }

  @Test
  fun storedEmbeddingsAreReusedSoNothingIsEmbeddedAgain() {
    val store = InMemoryEmbeddingStore()
    prepare(store = store)
    val again = FakeEmbedder()

    val search = prepare(embedder = again, store = store)

    assertEquals(emptyList<String>(), again.embedded)
    assertEquals("blackout", found("Nejde elektřina", search).first())
  }

  @Test
  fun onlyANewOrChangedCardIsEmbeddedAgain() {
    val store = InMemoryEmbeddingStore()
    prepare(store = store)
    val changedWater =
      WATER.copy(versions = WATER.versions + ("cs" to WATER.versions.getValue("cs").copy(body = "Převař vodu.")))
    val newCard =
      card(
        id = "new",
        versions = mapOf("en" to CardVersion("Batteries", "Keep spare batteries.", emptyList())),
      )
    val again = FakeEmbedder()

    prepare(
      testKnowledgeBase(listOf(BLACKOUT, changedWater, FIRST_AID, EMERGENCY_KIT, newCard)),
      again,
      store,
    )

    assertEquals(
      listOf("Pitná voda\nžízeň, nejde voda, zásoba vody\n\nPřevař vodu.", "Batteries\n\nKeep spare batteries."),
      again.embedded,
    )
  }

  @Test
  fun anotherEmbeddingModelEmbedsEverythingAgain() {
    val store = InMemoryEmbeddingStore()
    prepare(store = store)
    val newer = FakeEmbedder(modelId = "fake-model-2")

    prepare(embedder = newer, store = store)

    assertEquals(embedder.embedded.toSet(), newer.embedded.toSet())
  }

  @Test
  fun theStoreKeepsOnlyTheEmbeddingsOfTheCurrentKnowledgeBase() {
    val store = InMemoryEmbeddingStore()
    prepare(store = store)
    val withAllCards = store.load().size

    prepare(testKnowledgeBase(listOf(BLACKOUT)), store = store)
    prepare(store = store)

    assertEquals(withAllCards, store.load().size)
  }

  @Test
  fun embeddingsSurviveInAFileBetweenLaunches() {
    val file = File.createTempFile("card-embeddings", ".bin").apply { delete() }
    try {
      prepare(store = FileEmbeddingStore(file))
      val again = FakeEmbedder()

      val search = prepare(embedder = again, store = FileEmbeddingStore(file))

      assertEquals(emptyList<String>(), again.embedded)
      assertEquals("first-aid", found("Soused omdlel", search).first())
    } finally {
      file.delete()
    }
  }

  @Test
  fun aDamagedFileOnlyMeansEmbeddingTheCardsAgain() {
    val file = File.createTempFile("card-embeddings", ".bin")
    try {
      file.writeBytes(byteArrayOf(0, 0, 0, 1, 0, 0, 0, 5, 1))

      prepare(store = FileEmbeddingStore(file))

      assertTrue(embedder.embedded.isNotEmpty())
      assertTrue(FileEmbeddingStore(file).load().isNotEmpty())
    } finally {
      file.delete()
    }
  }
}
