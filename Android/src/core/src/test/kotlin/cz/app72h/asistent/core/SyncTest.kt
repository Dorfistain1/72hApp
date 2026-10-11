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

import java.io.IOException
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Seam B: Sync, with a fake source instead of the network and a temporary folder as the phone. */
class SyncTest {
  @get:Rule val folder = TemporaryFolder()

  private val dir by lazy { folder.newFolder("knowledge_base") }
  private val bundled = testKnowledgeBase()
  private var now = 1_000L

  private fun synced(flavour: Flavour = Flavour.DEV) = SyncedKnowledgeBase(dir, flavour) { now }

  @Test
  fun syncStoresTheSnapshotAndItsImagesOnThePhone() {
    val source = FakeSource(snapshot(hash = hash(1), image = PICTURE))

    val result = synced().sync(current = bundled, source = source)

    val loaded = (result as SyncResult.NewKnowledgeBase).synced
    assertEquals(hash(1), loaded.knowledgeBase.hash)
    assertEquals(listOf("water"), loaded.knowledgeBase.cards.map { it.id })
    assertArrayEquals(PICTURE, loaded.imageFile("tap").readBytes())
    // A later launch finds the same Knowledge Base.
    assertEquals(hash(1), synced().load()?.knowledgeBase?.hash)
  }

  @Test
  fun nothingIsDownloadedWhenTheHashesMatch() {
    val source = FakeSource(snapshot(hash = bundled.hash, image = PICTURE))

    val result = synced().sync(current = bundled, source = source)

    assertEquals(SyncResult.UpToDate, result)
    assertEquals(0, source.snapshotDownloads)
    assertEquals(0, source.imageDownloads)
    assertNull(synced().load())
  }

  @Test
  fun aHashIsShownByItsFirstEightDigits() {
    assertEquals("9f86d081", shortHash("sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"))
  }

  @Test
  fun syncRemembersWhenItHappened() {
    now = 42_000L
    synced().sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))

    assertEquals(42_000L, synced().load()?.syncedAt)
  }

  @Test
  fun anImageThatDoesNotMatchItsHashKeepsThePreviousKnowledgeBase() {
    synced().sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))
    val previous = synced().load()!!.knowledgeBase

    val broken = FakeSource(snapshot(hash = hash(2), image = OTHER_PICTURE), image = PICTURE)
    val result = synced().sync(current = previous, source = broken)

    assertTrue("$result", result is SyncResult.Failed && "tap" in result.message)
    val kept = synced().load()!!
    assertEquals(hash(1), kept.knowledgeBase.hash)
    assertArrayEquals(PICTURE, kept.imageFile("tap").readBytes())
  }

  @Test
  fun aRejectedSnapshotKeepsThePreviousKnowledgeBaseAndSaysWhy() {
    synced().sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))
    val previous = synced().load()!!.knowledgeBase

    val result =
      synced().sync(current = previous, source = FakeSource("""{"formatVersion": 2}""", hash(2)))

    assertTrue("$result", result is SyncResult.Failed && "kind: missing" in result.message)
    assertEquals(hash(1), synced().load()?.knowledgeBase?.hash)
  }

  @Test
  fun aBrokenConnectionKeepsThePreviousKnowledgeBase() {
    synced().sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))
    val previous = synced().load()!!.knowledgeBase

    val offline = FakeSource(snapshot(hash = hash(2), image = OTHER_PICTURE), failImages = true)
    val result = synced().sync(current = previous, source = offline)

    assertTrue("$result", result is SyncResult.Failed && "offline" in result.message)
    assertEquals(hash(1), synced().load()?.knowledgeBase?.hash)
  }

  @Test
  fun anInterruptedSyncLeavesNothingBehindForTheNextOne() {
    synced().sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))
    val previous = synced().load()!!.knowledgeBase
    synced()
      .sync(
        current = previous,
        source = FakeSource(snapshot(hash = hash(2), image = OTHER_PICTURE), failImages = true),
      )

    val result =
      synced()
        .sync(
          current = previous,
          source = FakeSource(snapshot(hash = hash(3), image = OTHER_PICTURE)),
        )

    assertTrue("$result", result is SyncResult.NewKnowledgeBase)
    assertArrayEquals(OTHER_PICTURE, synced().load()!!.imageFile("tap").readBytes())
    // Only the active Knowledge Base stays on the phone, not the one before nor a half-staged one.
    assertEquals(1, dir.listFiles()!!.count { it.isDirectory })
  }

  @Test
  fun imagesAlreadyOnThePhoneAreNotDownloadedAgain() {
    synced().sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))
    val previous = synced().load()!!.knowledgeBase

    val source = FakeSource(snapshot(hash = hash(2), image = PICTURE))
    synced().sync(current = previous, source = source)

    assertEquals(0, source.imageDownloads)
    assertArrayEquals(PICTURE, synced().load()!!.imageFile("tap").readBytes())
  }

  @Test
  fun imagesBuiltIntoTheAppAreNotDownloaded() {
    val source = FakeSource(snapshot(hash = hash(1), image = PICTURE))

    synced()
      .sync(
        current = bundled,
        source = source,
        builtInImage = { sha256 -> PICTURE.takeIf { sha256 == sha256(PICTURE) } },
      )

    assertEquals(0, source.imageDownloads)
    assertArrayEquals(PICTURE, synced().load()!!.imageFile("tap").readBytes())
  }

  @Test
  fun theCitizensBuildNeverStoresADraft() {
    val result =
      synced(Flavour.PROD)
        .sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))

    assertTrue("$result", result is SyncResult.Failed && "Draft" in result.message)
    assertNull(synced(Flavour.PROD).load())
  }

  @Test
  fun aStoredDraftIsNotLoadedByTheCitizensBuild() {
    synced().sync(current = bundled, source = FakeSource(snapshot(hash = hash(1), image = PICTURE)))

    assertNull(synced(Flavour.PROD).load())
  }

  private class FakeSource(
    private val snapshot: String,
    private val hash: String = HASH_FIELD.find(snapshot)!!.groupValues[1],
    private val image: ByteArray? = null,
    private val failImages: Boolean = false,
  ) : KnowledgeBaseSource {
    var snapshotDownloads = 0
    var imageDownloads = 0

    override fun hash() = hash

    override fun snapshot(): String {
      snapshotDownloads++
      return snapshot
    }

    override fun image(url: String): ByteArray {
      imageDownloads++
      if (failImages) throw IOException("offline")
      return image ?: IMAGES.getValue(url)
    }
  }

  private companion object {
    val PICTURE = byteArrayOf(1, 2, 3)
    val OTHER_PICTURE = byteArrayOf(4, 5, 6)
    val IMAGES =
      mapOf(url(PICTURE) to PICTURE, url(OTHER_PICTURE) to OTHER_PICTURE)
    val HASH_FIELD = Regex(""""hash": "([^"]+)"""")

    fun hash(n: Int) = "sha256:" + n.toString().padStart(64, '0')

    fun sha256(bytes: ByteArray) =
      MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    fun url(bytes: ByteArray) = "https://images.example.org/${sha256(bytes)}"

    /** A Draft with one card showing the image `tap`, whose file is [image]. */
    fun snapshot(hash: String, image: ByteArray) =
      """
      {
        "formatVersion": 2,
        "kind": "draft",
        "hash": "$hash",
        "languages": ["en"],
        "fallbackLanguage": "en",
        "assistantInstructions": { "en": "Answer only from the Knowledge Cards." },
        "appTexts": {},
        "images": [
          { "id": "tap", "url": "${url(image)}", "sha256": "${sha256(image)}", "description": {} }
        ],
        "needs": [],
        "cards": [
          {
            "id": "water",
            "folder": [],
            "isTip": false,
            "images": ["tap"],
            "sources": [],
            "versions": { "en": { "title": "Water", "body": "Boil it.", "keywords": [], "needTexts": {} } }
          }
        ]
      }
      """
        .trimIndent()
  }
}

/** Seam B: reading the Draft from the Studio's Firestore over its REST interface. */
class FirestoreKnowledgeBaseSourceTest {
  private val document =
    "https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents/snapshots/draft"

  @Test
  fun readsTheHashAloneThenTheSnapshot() {
    val asked = mutableListOf<String>()
    val source =
      FirestoreKnowledgeBaseSource(document) { url ->
        asked += url
        when {
          url.endsWith("mask.fieldPaths=hash") ->
            """{"name": "x", "fields": {"hash": {"stringValue": "sha256:1"}}}"""
          url.endsWith("mask.fieldPaths=snapshot") ->
            """{"fields": {"snapshot": {"stringValue": "{\"formatVersion\": 1}"}}}"""
          else -> "picture"
        }.toByteArray()
      }

    assertEquals("sha256:1", source.hash())
    assertEquals("""{"formatVersion": 1}""", source.snapshot())
    assertEquals("picture", String(source.image("https://images.example.org/a")))
    assertEquals(
      listOf(
        "$document?mask.fieldPaths=hash",
        "$document?mask.fieldPaths=snapshot",
        "https://images.example.org/a",
      ),
      asked,
    )
  }

  @Test
  fun aDocumentWithoutTheFieldIsAClearError() {
    val source = FirestoreKnowledgeBaseSource(document) { """{"name": "x"}""".toByteArray() }

    val error = runCatching { source.hash() }.exceptionOrNull()

    assertTrue("$error", error is IOException && "hash" in error.message!!)
  }
}
