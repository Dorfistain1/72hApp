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
import java.net.HttpURLConnection
import java.net.URL
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.UUID
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Where Sync reads the latest Knowledge Base from: the Draft for `dev`, the latest Release for `prod`. */
interface KnowledgeBaseSource {
  /** The hash of the snapshot the source holds now, so an unchanged one is not downloaded. */
  fun hash(): String

  fun snapshot(): String

  /** The image file at [url], one of the snapshot's image URLs. */
  fun image(url: String): ByteArray
}

/**
 * Fetches the bytes at a URL; throws [IOException] when it cannot, [NotFoundException] when there
 * is nothing at the URL.
 */
fun interface Http {
  fun get(url: String): ByteArray
}

/** Nothing at the URL (HTTP 404), e.g. the snapshot document of a Release before the first one. */
class NotFoundException(message: String) : IOException(message)

/** Plain HTTP GET over `java.net`; blocks, so call it off the main thread. */
object UrlHttp : Http {
  override fun get(url: String): ByteArray {
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      val code = connection.responseCode
      if (code == HttpURLConnection.HTTP_NOT_FOUND) throw NotFoundException("Nothing at $url")
      if (code !in 200..299) throw IOException("HTTP $code from $url")
      return connection.inputStream.use { it.readBytes() }
    } finally {
      connection.disconnect()
    }
  }
}

/**
 * The snapshot in one Firestore document read through Firestore's REST interface, with no sign-in
 * (the rules let anyone read snapshots). The document has a `hash` and a `snapshot` (the snapshot's
 * JSON) field, as the Studio writes them; each is fetched on its own so a Sync with nothing new
 * downloads only the hash.
 */
class FirestoreKnowledgeBaseSource(private val documentUrl: String, private val http: Http) :
  KnowledgeBaseSource {
  override fun hash() = field("hash")

  override fun snapshot() = field("snapshot")

  override fun image(url: String) = http.get(url)

  private fun field(name: String): String {
    val body = String(http.get("$documentUrl?mask.fieldPaths=$name"), Charsets.UTF_8)
    val document =
      try {
        Json.parseToJsonElement(body) as? JsonObject
      } catch (e: SerializationException) {
        null
      }
    val value = ((document?.get("fields") as? JsonObject)?.get(name) as? JsonObject)?.get("stringValue")
    return (value as? JsonPrimitive)?.takeIf { it.isString }?.content
      ?: throw IOException("The Studio's snapshot document has no \"$name\" text field")
  }
}

/**
 * How the team sees a snapshot's [hash]: its first 8 hex digits, the same in the Studio and in the
 * `dev` app, so an Author can tell whether the phone has their latest Draft.
 */
fun shortHash(hash: String): String = hash.removePrefix("sha256:").take(8)

sealed interface SyncResult {
  /** The phone already has the source's Knowledge Base; nothing was downloaded. */
  data object UpToDate : SyncResult

  /** The phone now has the source's Knowledge Base. */
  data class NewKnowledgeBase(val synced: Synced) : SyncResult

  /** Nothing changed on the phone; [message] says why, for the team. */
  data class Failed(val message: String) : SyncResult
}

/** A Knowledge Base brought by Sync and stored on the phone. */
class Synced(
  val knowledgeBase: KnowledgeBase,
  /** When the Sync finished, in milliseconds since the epoch. */
  val syncedAt: Long,
  private val imagesDir: File,
) {
  /** The file of the image with [imageId]. */
  fun imageFile(imageId: String) = File(imagesDir, imageId)

  /** The stored file of an image with this SHA-256; null if there is none or it is unreadable. */
  fun imageWithHash(sha256: String): ByteArray? =
    knowledgeBase.images
      .firstOrNull { it.sha256 == sha256 }
      ?.let { runCatching { imageFile(it.id).readBytes() }.getOrNull() }
}

/**
 * The Knowledge Base Sync keeps in [dir] on the phone.
 *
 * Each Sync downloads into a new folder beside the active one and checks everything there: the
 * snapshot must load and every image must match its hash. Only then does the small `current` file,
 * which names the active folder, get replaced in one atomic step. A Sync that fails or is
 * interrupted at any point therefore leaves the previous Knowledge Base active, and its leftovers
 * are removed by the next Sync.
 */
class SyncedKnowledgeBase(
  private val dir: File,
  private val flavour: Flavour,
  private val clock: () -> Long = System::currentTimeMillis,
) {
  private val current = File(dir, CURRENT_FILE)

  /** The Knowledge Base the last Sync brought; null if there is none or it no longer loads. */
  fun load(): Synced? {
    val name = runCatching { current.readText().trim() }.getOrNull() ?: return null
    return loadFolder(File(dir, name))
  }

  /**
   * Brings the phone up to date with [source], unless it already has its hash ([current] is the
   * Knowledge Base the app uses now, possibly the built-in one). Images already on the phone, in
   * the last synced Knowledge Base or by [builtInImage] (SHA-256 → file), are not downloaded again.
   * Blocks on the network: call it off the main thread.
   */
  @Synchronized
  fun sync(
    current: KnowledgeBase,
    source: KnowledgeBaseSource,
    builtInImage: (sha256: String) -> ByteArray? = { null },
  ): SyncResult {
    val staging = File(dir, "kb-${UUID.randomUUID()}")
    return try {
      if (source.hash() == current.hash) return SyncResult.UpToDate
      removeAllBut(activeFolder())
      val json = source.snapshot()
      val knowledgeBase =
        when (val result = loadSnapshot(json, flavour)) {
          is SnapshotResult.Loaded -> result.knowledgeBase
          is SnapshotResult.Rejected ->
            return SyncResult.Failed(
              "The snapshot was rejected: ${result.errors.joinToString("; ")}"
            )
        }
      if (knowledgeBase.hash == current.hash) return SyncResult.UpToDate

      val imagesDir = File(staging, IMAGES_DIR).apply { mkdirs() }
      val onPhone = load()
      for (image in knowledgeBase.images) {
        val bytes =
          onPhone?.imageWithHash(image.sha256)?.takeIf { sha256(it) == image.sha256 }
            ?: builtInImage(image.sha256)?.takeIf { sha256(it) == image.sha256 }
            ?: source.image(image.url)
        if (sha256(bytes) != image.sha256) {
          return SyncResult.Failed("Image \"${image.id}\" does not match its sha256 in the snapshot")
        }
        File(imagesDir, image.id).writeBytes(bytes)
      }
      File(staging, SNAPSHOT_FILE).writeText(json)
      File(staging, SYNCED_AT_FILE).writeText(clock().toString())
      // Read back what was written, so the swap never activates a folder that does not load.
      val synced =
        loadFolder(staging) ?: return SyncResult.Failed("The downloaded Knowledge Base did not load")

      val next = File(dir, "$CURRENT_FILE.tmp")
      next.writeText(staging.name)
      Files.move(
        next.toPath(),
        this.current.toPath(),
        StandardCopyOption.ATOMIC_MOVE,
        StandardCopyOption.REPLACE_EXISTING,
      )
      // The swap is done: a folder left behind is removed by the next Sync, not reported as a failure.
      runCatching { removeAllBut(staging) }
      SyncResult.NewKnowledgeBase(synced)
    } catch (e: Exception) {
      SyncResult.Failed(e.message ?: e.javaClass.simpleName)
    } finally {
      if (activeFolder() != staging) staging.deleteRecursively()
    }
  }

  private fun activeFolder(): File? =
    runCatching { File(dir, current.readText().trim()) }.getOrNull()

  /** Deletes every Knowledge Base folder in [dir] except [keep]. */
  private fun removeAllBut(keep: File?) {
    dir.listFiles()
      ?.filter { it.isDirectory && it != keep }
      ?.forEach { it.deleteRecursively() }
  }

  private fun loadFolder(folder: File): Synced? {
    val json = runCatching { File(folder, SNAPSHOT_FILE).readText() }.getOrNull() ?: return null
    val knowledgeBase = (loadSnapshot(json, flavour) as? SnapshotResult.Loaded)?.knowledgeBase
    val syncedAt = runCatching { File(folder, SYNCED_AT_FILE).readText().trim().toLong() }.getOrNull()
    if (knowledgeBase == null || syncedAt == null) return null
    return Synced(knowledgeBase, syncedAt, File(folder, IMAGES_DIR))
  }

  private companion object {
    const val CURRENT_FILE = "current"
    const val SNAPSHOT_FILE = "snapshot.json"
    const val SYNCED_AT_FILE = "synced-at"
    const val IMAGES_DIR = "images"
  }
}
