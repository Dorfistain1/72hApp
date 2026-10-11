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
import java.io.IOException
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Seam B: how the prod app offers a newer Release, with a fake source instead of the network. */
class ReleaseUpdatesTest {
  private val current = testKnowledgeBase().copy(kind = SnapshotKind.RELEASE, releaseNumber = 1)
  private val postponed =
    object : PostponedRelease {
      var hash: String? = null

      override fun read() = hash

      override fun write(hash: String) {
        this.hash = hash
      }
    }
  private val updates = ReleaseUpdates(postponed)

  @Test
  fun aNewerReleaseIsOfferedWithAQuestion() {
    assertEquals(ReleaseOffer.Ask(hash(2)), updates.check(current, ReleaseSource(hash(2))))
  }

  @Test
  fun theReleaseThePhoneHasIsNotOffered() {
    assertEquals(ReleaseOffer.None, updates.check(current, ReleaseSource(current.hash)))
  }

  @Test
  fun offlineOrBeforeTheFirstReleaseNothingIsOffered() {
    assertEquals(ReleaseOffer.None, updates.check(current, ReleaseSource(failure = IOException("offline"))))
    assertEquals(ReleaseOffer.None, updates.check(current, ReleaseSource(failure = NotFoundException("no doc"))))
  }

  @Test
  fun aPostponedReleaseShowsOnlyABadgeFromThenOn() {
    val offer = updates.check(current, ReleaseSource(hash(2))) as ReleaseOffer.Ask

    assertEquals(ReleaseOffer.Badge(hash(2)), updates.postpone(offer))
    // The next launch does not ask again.
    assertEquals(ReleaseOffer.Badge(hash(2)), ReleaseUpdates(postponed).check(current, ReleaseSource(hash(2))))
  }

  @Test
  fun aReleaseNewerThanThePostponedOneIsAskedAbout() {
    updates.postpone(ReleaseOffer.Ask(hash(2)))

    assertEquals(ReleaseOffer.Ask(hash(3)), updates.check(current, ReleaseSource(hash(3))))
  }

  @Test
  fun theSyncedKnowledgeBaseIsUsedUnlessTheAppBringsANewerRelease() {
    fun release(n: Int) = current.copy(releaseNumber = n)
    val draft = current.copy(kind = SnapshotKind.DRAFT, releaseNumber = null)

    assertTrue(prefersSynced(bundled = release(1), synced = release(2)))
    assertTrue(prefersSynced(bundled = release(2), synced = release(2)))
    // An app update with a newer Release than the one synced before.
    assertFalse(prefersSynced(bundled = release(3), synced = release(2)))
    // The team's Draft always wins in dev.
    assertTrue(prefersSynced(bundled = release(3), synced = draft))
  }

  private class ReleaseSource(private val hash: String = "", private val failure: Exception? = null) :
    KnowledgeBaseSource {
    override fun hash(): String = failure?.let { throw it } ?: hash

    override fun snapshot() = error("only the hash is read when checking")

    override fun image(url: String) = error("only the hash is read when checking")
  }
}

/** Seam B: the APK build bundling the latest Release, with a fake source instead of the network. */
class BundleReleaseTest {
  @get:Rule val folder = TemporaryFolder()

  private val out by lazy { File(folder.root, "knowledge_base") }

  @Test
  fun theLatestReleaseAndItsImagesAreBundled() {
    val bundled = bundleRelease(FakeSource(release(number = 4, image = PICTURE)), out)

    assertEquals(4, bundled?.releaseNumber)
    val again = loadSnapshot(File(out, "snapshot.json").readText(), Flavour.PROD)
    assertEquals(4, (again as SnapshotResult.Loaded).knowledgeBase.releaseNumber)
    assertArrayEquals(PICTURE, File(out, "images/tap").readBytes())
  }

  @Test
  fun beforeTheFirstReleaseNothingIsBundled() {
    File(out, "images").mkdirs()
    File(out, "snapshot.json").writeText("old")

    val bundled = bundleRelease(FakeSource(missing = true), out)

    assertNull(bundled)
    assertEquals(emptyList<String>(), out.list()?.toList().orEmpty())
  }

  @Test
  fun anInvalidReleaseFailsTheBuildSayingWhy() {
    val error = runCatching { bundleRelease(FakeSource("""{"formatVersion": 2}"""), out) }.exceptionOrNull()

    assertTrue("$error", error is InvalidReleaseException && "kind: missing" in error.message!!)
  }

  @Test
  fun aDraftIsNeverBundled() {
    val draft = release(number = 4, image = PICTURE).replace(""""kind": "release", "releaseNumber": 4""", """"kind": "draft"""")

    val error = runCatching { bundleRelease(FakeSource(draft), out) }.exceptionOrNull()

    assertTrue("$error", error is InvalidReleaseException && "Draft" in error.message!!)
  }

  @Test
  fun anImageThatDoesNotMatchItsHashFailsTheBuild() {
    val error = runCatching { bundleRelease(FakeSource(release(4, PICTURE), image = OTHER_PICTURE), out) }.exceptionOrNull()

    assertTrue("$error", error is InvalidReleaseException && "tap" in error.message!!)
  }

  private class FakeSource(
    private val snapshot: String = "",
    private val image: ByteArray = PICTURE,
    private val missing: Boolean = false,
  ) : KnowledgeBaseSource {
    override fun hash(): String = if (missing) throw NotFoundException("no Release") else hash(1)

    override fun snapshot() = snapshot

    override fun image(url: String) = image
  }

  private companion object {
    val PICTURE = byteArrayOf(1, 2, 3)
    val OTHER_PICTURE = byteArrayOf(4, 5, 6)

    /** Release [number] with one card showing the image `tap`, whose file is [image]. */
    fun release(number: Int, image: ByteArray) =
      """
      {
        "formatVersion": 2,
        "kind": "release", "releaseNumber": $number,
        "hash": "${hash(number)}",
        "languages": ["en"],
        "fallbackLanguage": "en",
        "assistantInstructions": { "en": "Answer only from the Knowledge Cards." },
        "appTexts": {},
        "images": [
          { "id": "tap", "url": "https://images.example.org/tap", "sha256": "${sha256(image)}", "description": {} }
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

    fun sha256(bytes: ByteArray) =
      MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
  }
}

private fun hash(n: Int) = "sha256:" + n.toString().padStart(64, '0')
